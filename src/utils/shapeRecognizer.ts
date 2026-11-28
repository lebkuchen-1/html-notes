import type { Stroke, StrokePoint } from '../types';
import { drawStroke, getStrokeBounds, resolveStrokeColor } from './canvasRenderer';
import type { PaperConfig, ThemeMode } from '../types';

export interface Pt2D {
  x: number;
  y: number;
}

export type RecognizedShapeKind =
  | 'line'
  | 'arrow'
  | 'curve'
  | 'polyline'
  | 'circle'
  | 'ellipse'
  | 'square'
  | 'rect'
  | 'triangle'
  | 'diamond'
  | 'quad'
  | 'pentagon'
  | 'hexagon';

export interface RecognizedShapeResult {
  kind: RecognizedShapeKind;
  label: string;
  stroke: Stroke;
  /** Confidence score 0..1 (higher is tighter geometric match) */
  confidence: number;
  /** Whether a shape endpoint snapped to another existing shape */
  snappedAnchor?: Pt2D | null;
}

export interface ShapeRecognitionOptions {
  /** Whether closed shapes should get translucent fill */
  filled?: boolean;
  /** Keep straight lines drawn with highlighter in the highlighter layer */
  isHighlighter?: boolean;
  /** Strictness mode: 'hold' (pen draw & hold) vs 'auto' (dedicated Shapes tool) */
  mode?: 'hold' | 'auto';
  /** Existing strokes on the page for optional endpoint snapping */
  existingStrokes?: readonly Stroke[];
  /** Logical/world snap distance when snapping endpoints to existing shapes (0 = disabled) */
  snapRadius?: number;
}

export interface SnappedShapeSession {
  kind: RecognizedShapeKind;
  label: string;
  snappedAtMs: number;
  baseStroke: Stroke;
  currentStroke: Stroke;
  /** For closed shapes: center at snap moment */
  center: Pt2D;
  /** Cursor logical/world position at snap moment */
  snapCursor: Pt2D;
  initialRadius: number;
  initialAngle: number;
  /** Original stroke tool before potential live rotation (e.g. 'rect' -> 'polygon') */
  basePoints: Pt2D[];
  baseRotationDeg: number;
  /** Active snap indicator point while dragging */
  activeSnapPoint: Pt2D | null;
}

const TWO_PI = Math.PI * 2;

function dist(a: Pt2D, b: Pt2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function toStrokePoint(p: Pt2D): StrokePoint {
  return {
    x: Math.round(p.x * 10) / 10,
    y: Math.round(p.y * 10) / 10,
    pressure: 0.5,
  };
}

function normalizeAngleRad(a: number): number {
  let res = a % TWO_PI;
  if (res > Math.PI) res -= TWO_PI;
  if (res < -Math.PI) res += TWO_PI;
  return res;
}

function pointToSegmentDist(p: Pt2D, a: Pt2D, b: Pt2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return dist(p, a);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function pathLength(pts: readonly Pt2D[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += dist(pts[i - 1], pts[i]);
  }
  return total;
}

function computeBounds(pts: readonly Pt2D[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const width = maxX - minX;
  const height = maxY - minY;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    diag: Math.hypot(width, height),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/** Resamples a polyline uniformly by arc length to eliminate sampling-rate / speed bias */
function resamplePath(pts: readonly Pt2D[], targetCount: number): Pt2D[] {
  const n = pts.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: pts[0].x, y: pts[0].y }];

  const totalLen = pathLength(pts);
  if (totalLen < 1e-4) return [{ x: pts[0].x, y: pts[0].y }];

  const count = Math.max(8, targetCount);
  const step = totalLen / (count - 1);
  const out: Pt2D[] = [{ x: pts[0].x, y: pts[0].y }];

  let acc = 0;
  let prev = pts[0];
  let i = 1;

  while (i < n && out.length < count) {
    const curr = pts[i];
    const segLen = dist(prev, curr);
    if (segLen < 1e-6) {
      i++;
      continue;
    }
    if (acc + segLen >= step) {
      const remain = step - acc;
      const t = remain / segLen;
      const nx = prev.x + (curr.x - prev.x) * t;
      const ny = prev.y + (curr.y - prev.y) * t;
      const nextPt = { x: nx, y: ny };
      out.push(nextPt);
      prev = nextPt;
      acc = 0;
    } else {
      acc += segLen;
      prev = curr;
      i++;
    }
  }

  while (out.length < count) {
    const last = pts[n - 1];
    out.push({ x: last.x, y: last.y });
  }
  return out;
}

/** Smooths tiny hand jitter with a lightweight 3-tap box kernel (preserving endpoints) */
function lightSmooth(pts: readonly Pt2D[], closed: boolean): Pt2D[] {
  const n = pts.length;
  if (n < 5) return pts.slice();
  const out: Pt2D[] = new Array(n);
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) {
      out[i] = pts[i];
      continue;
    }
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    out[i] = {
      x: prev.x * 0.2 + curr.x * 0.6 + next.x * 0.2,
      y: prev.y * 0.2 + curr.y * 0.6 + next.y * 0.2,
    };
  }
  return out;
}

/** Ramer-Douglas-Peucker simplification returning vertex coordinates */
function rdpSimplify(pts: readonly Pt2D[], epsilon: number): Pt2D[] {
  const n = pts.length;
  if (n <= 2) return pts.slice();

  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: number[] = [0, n - 1];

  while (stack.length >= 2) {
    const end = stack.pop()!;
    const start = stack.pop()!;
    if (end - start <= 1) continue;

    let maxD = -1;
    let bestIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = pointToSegmentDist(pts[i], pts[start], pts[end]);
      if (d > maxD) {
        maxD = d;
        bestIdx = i;
      }
    }

    if (maxD > epsilon && bestIdx !== -1) {
      keep[bestIdx] = 1;
      stack.push(start, bestIdx, bestIdx, end);
    }
  }

  const out: Pt2D[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

/** Polygon signed area (shoelace formula) */
function polygonSignedArea(pts: readonly Pt2D[]): number {
  let sum = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

/** Interior angle in degrees at vertex `curr` between `prev -> curr` and `next -> curr` */
function cornerAngleDeg(prev: Pt2D, curr: Pt2D, next: Pt2D): number {
  const v1x = prev.x - curr.x;
  const v1y = prev.y - curr.y;
  const v2x = next.x - curr.x;
  const v2y = next.y - curr.y;
  const l1 = Math.hypot(v1x, v1y);
  const l2 = Math.hypot(v2x, v2y);
  if (l1 < 1e-6 || l2 < 1e-6) return 180;
  const cos = clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Snap an angle (radians) to cardinal/45° increments if within thresholdDeg */
function snapLineEndpoint(start: Pt2D, end: Pt2D, thresholdDeg = 5.5, include45 = true): Pt2D {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return end;
  const angle = Math.atan2(dy, dx);
  const step = include45 ? Math.PI / 4 : Math.PI / 2;
  const nearest = Math.round(angle / step) * step;
  const diffDeg = Math.abs(normalizeAngleRad(angle - nearest)) * (180 / Math.PI);
  if (diffDeg <= thresholdDeg) {
    return {
      x: start.x + Math.cos(nearest) * len,
      y: start.y + Math.sin(nearest) * len,
    };
  }
  return end;
}

/** Evaluates RMS and max geometric distance of `samples` to a polygon (closed or open) */
function evalPolygonFit(
  samples: readonly Pt2D[],
  vertices: readonly Pt2D[],
  closed: boolean
): { rms: number; max: number } {
  const m = vertices.length;
  if (m < 2 || samples.length === 0) return { rms: Infinity, max: Infinity };
  const edgeCount = closed ? m : m - 1;
  let sumSq = 0;
  let maxD = 0;
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i];
    let best = Infinity;
    for (let e = 0; e < edgeCount; e++) {
      const a = vertices[e];
      const b = vertices[(e + 1) % m];
      const d = pointToSegmentDist(p, a, b);
      if (d < best) best = d;
    }
    sumSq += best * best;
    if (best > maxD) maxD = best;
  }
  return { rms: Math.sqrt(sumSq / samples.length), max: maxD };
}

/** Monotone chain convex hull (CCW) */
function convexHull(pts: readonly Pt2D[]): Pt2D[] {
  if (pts.length <= 3) return pts.slice();
  const sorted = pts.slice().sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: Pt2D, a: Pt2D, b: Pt2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Pt2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Pt2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/** Minimum-area oriented bounding rectangle via edge orientations of the convex hull */
function fitMinAreaRectangle(pts: readonly Pt2D[]): {
  corners: Pt2D[];
  cx: number;
  cy: number;
  width: number;
  height: number;
  angleRad: number;
  area: number;
} {
  const hull = convexHull(pts);
  const candidates: number[] = [0]; // always test axis-aligned!
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    candidates.push(ang);
  }

  let bestArea = Infinity;
  let bestAngle = 0;
  let bestMinU = 0;
  let bestMaxU = 0;
  let bestMinV = 0;
  let bestMaxV = 0;

  for (const ang of candidates) {
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < hull.length; i++) {
      const p = hull[i];
      const u = p.x * cos + p.y * sin;
      const v = -p.x * sin + p.y * cos;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < bestArea) {
      bestArea = area;
      bestAngle = ang;
      bestMinU = minU;
      bestMaxU = maxU;
      bestMinV = minV;
      bestMaxV = maxV;
    }
  }

  // Snap near-axis-aligned rectangle cleanly to 0° (or 45° for rotated square/diamond)
  const mod90 = ((bestAngle % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
  const distToAxisDeg = Math.min(mod90, Math.PI / 2 - mod90) * (180 / Math.PI);
  let finalAngle = bestAngle;
  if (distToAxisDeg <= 11) {
    finalAngle = 0;
  } else if (Math.abs(mod90 - Math.PI / 4) * (180 / Math.PI) <= 6) {
    finalAngle = Math.PI / 4;
  }

  // Re-project points (slightly trimming 1% outliers? No, use exact hull projection for full coverage)
  const cos = Math.cos(finalAngle);
  const sin = Math.sin(finalAngle);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const u = p.x * cos + p.y * sin;
    const v = -p.x * sin + p.y * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  // Use average of inner/outer band if slightly bowed? Keep exact tight box for clean snapping
  const width = maxU - minU;
  const height = maxV - minV;
  const cu = (minU + maxU) / 2;
  const cv = (minV + maxV) / 2;
  const cx = cu * cos - cv * sin;
  const cy = cu * sin + cv * cos;

  const toWorld = (u: number, v: number): Pt2D => ({
    x: u * cos - v * sin,
    y: u * sin + v * cos,
  });

  const corners = [
    toWorld(minU, minV),
    toWorld(maxU, minV),
    toWorld(maxU, maxV),
    toWorld(minU, maxV),
  ];

  // Recompute exact area with snapped angle
  const area = width * height;
  // Keep unused vars referenced cleanly
  void bestMinU;
  void bestMaxU;
  void bestMinV;
  void bestMaxV;

  return { corners, cx, cy, width, height, angleRad: finalAngle, area };
}

/** Robust PCA-based ellipse & circle fit on uniformly resampled closed loop points */
function fitEllipseAndCircle(loop: readonly Pt2D[]): {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rotRad: number;
  ellipseRms: number;
  ellipseMax: number;
  circleR: number;
  circleRms: number;
  circleMax: number;
} {
  const n = loop.length;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += loop[i].x;
    cy += loop[i].y;
  }
  cx /= n;
  cy /= n;

  // Refine center using bounding-box midpoint blended with centroid (helps when loop isn't 100% uniform)
  const b = computeBounds(loop);
  cx = cx * 0.65 + b.cx * 0.35;
  cy = cy * 0.65 + b.cy * 0.35;

  // 2x2 covariance for principal axis orientation
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = loop[i].x - cx;
    const dy = loop[i].y - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  sxx /= n;
  syy /= n;
  sxy /= n;

  let rotRad = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  // Snap near-axis-aligned ellipses cleanly to 0° / 90°
  const mod90 = ((rotRad % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
  const distAxisDeg = Math.min(mod90, Math.PI / 2 - mod90) * (180 / Math.PI);
  if (distAxisDeg <= 12) {
    rotRad = 0;
  }

  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);

  // Project onto principal axes
  let u2Sum = 0;
  let v2Sum = 0;
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;

  for (let i = 0; i < n; i++) {
    const dx = loop[i].x - cx;
    const dy = loop[i].y - cy;
    const u = dx * cos + dy * sin;
    const v = -dx * sin + dy * cos;
    u2Sum += u * u;
    v2Sum += v * v;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  // Re-center along principal axes so oval sits symmetrically inside the drawn ink
  const du = (minU + maxU) / 2;
  const dv = (minV + maxV) / 2;
  cx += du * cos - dv * sin;
  cy += du * sin + dv * cos;

  let rx = Math.max(4, Math.sqrt(2 * (u2Sum / n)) * 0.5 + ((maxU - minU) / 2) * 0.5);
  let ry = Math.max(4, Math.sqrt(2 * (v2Sum / n)) * 0.5 + ((maxV - minV) / 2) * 0.5);

  // One scale-refinement pass so mean normalized radius equals 1.0
  let meanNormR = 0;
  for (let i = 0; i < n; i++) {
    const dx = loop[i].x - cx;
    const dy = loop[i].y - cy;
    const u = dx * cos + dy * sin;
    const v = -dx * sin + dy * cos;
    meanNormR += Math.hypot(u / rx, v / ry);
  }
  meanNormR /= n;
  if (meanNormR > 0.5 && meanNormR < 2.0) {
    rx *= meanNormR;
    ry *= meanNormR;
  }

  // Geometric boundary distance error for ellipse (first-order Sampson distance)
  let eSumSq = 0;
  let eMax = 0;
  for (let i = 0; i < n; i++) {
    const dx = loop[i].x - cx;
    const dy = loop[i].y - cy;
    const u = dx * cos + dy * sin;
    const v = -dx * sin + dy * cos;
    const f = Math.hypot(u / rx, v / ry) - 1;
    // Gradient magnitude of g(u,v) = hypot(u/rx, v/ry)
    const r = Math.max(1e-4, Math.hypot(u / rx, v / ry));
    const gx = u / (rx * rx * r);
    const gy = v / (ry * ry * r);
    const grad = Math.max(1e-4, Math.hypot(gx, gy));
    const d = Math.abs(f) / grad;
    eSumSq += d * d;
    if (d > eMax) eMax = d;
  }
  const ellipseRms = Math.sqrt(eSumSq / n);

  // Pure circle fit
  let rMean = 0;
  for (let i = 0; i < n; i++) {
    rMean += Math.hypot(loop[i].x - cx, loop[i].y - cy);
  }
  const circleR = Math.max(4, rMean / n);
  let cSumSq = 0;
  let cMax = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(Math.hypot(loop[i].x - cx, loop[i].y - cy) - circleR);
    cSumSq += d * d;
    if (d > cMax) cMax = d;
  }
  const circleRms = Math.sqrt(cSumSq / n);

  return {
    cx,
    cy,
    rx,
    ry,
    rotRad,
    ellipseRms,
    ellipseMax: eMax,
    circleR,
    circleRms,
    circleMax: cMax,
  };
}

/** Extracts clean closed-polygon corners by starting RDP at the sharpest corner & merging collinear/stub edges */
function extractClosedPolygonVertices(loop: readonly Pt2D[], epsFraction: number): Pt2D[] {
  const n = loop.length;
  if (n < 6) return loop.slice();

  const perim = pathLength(loop) + dist(loop[n - 1], loop[0]);
  // Find point farthest from centroid (reliably lands on a real vertex of triangles/rectangles/polygons!)
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += loop[i].x;
    cy += loop[i].y;
  }
  cx /= n;
  cy /= n;

  let startIdx = 0;
  let maxR = -1;
  for (let i = 0; i < n; i++) {
    const r = Math.hypot(loop[i].x - cx, loop[i].y - cy);
    if (r > maxR) {
      maxR = r;
      startIdx = i;
    }
  }

  // Rotate loop so startIdx is index 0, and append closure point
  const rotated: Pt2D[] = new Array(n + 1);
  for (let i = 0; i < n; i++) {
    rotated[i] = loop[(startIdx + i) % n];
  }
  rotated[n] = rotated[0];

  const eps = Math.max(5.5, perim * epsFraction);
  let verts = rdpSimplify(rotated, eps);
  if (verts.length >= 2 && dist(verts[0], verts[verts.length - 1]) < 1e-3) {
    verts.pop();
  }

  // Iteratively clean tiny stub edges & nearly-collinear vertices
  const minEdge = Math.max(10, perim * 0.065);
  let changed = true;
  let guard = 0;
  while (changed && verts.length > 3 && guard++ < 12) {
    changed = false;

    // 1. Remove nearly-straight vertices (> 154°)
    for (let i = 0; i < verts.length; i++) {
      const prev = verts[(i - 1 + verts.length) % verts.length];
      const curr = verts[i];
      const next = verts[(i + 1) % verts.length];
      if (cornerAngleDeg(prev, curr, next) > 154) {
        verts.splice(i, 1);
        changed = true;
        break;
      }
    }
    if (changed) continue;

    // 2. Collapse tiny stub edges caused by stroke start/end seam or rounded corner
    for (let i = 0; i < verts.length; i++) {
      const nextIdx = (i + 1) % verts.length;
      if (dist(verts[i], verts[nextIdx]) < minEdge) {
        const mid = {
          x: (verts[i].x + verts[nextIdx].x) / 2,
          y: (verts[i].y + verts[nextIdx].y) / 2,
        };
        verts[i] = mid;
        verts.splice(nextIdx, 1);
        changed = true;
        break;
      }
    }
  }

  return verts;
}

/** Finds maximum-area inscribed triangle from convex hull (great fallback for triangles with a rounded corner!) */
function fitBestTriangle(loop: readonly Pt2D[]): Pt2D[] | null {
  const hull = convexHull(loop);
  const m = hull.length;
  if (m < 3) return null;

  let bestArea = 0;
  let bestTri: [Pt2D, Pt2D, Pt2D] | null = null;
  // Hull typically has 8..24 points, so O(m^3) is < 3000 simple ops (~0.02ms)
  const pts = m > 28 ? rdpSimplify([...hull, hull[0]], 3).slice(0, -1) : hull;
  const k = pts.length;
  if (k < 3) return null;

  for (let i = 0; i < k - 2; i++) {
    for (let j = i + 1; j < k - 1; j++) {
      for (let l = j + 1; l < k; l++) {
        const a = pts[i];
        const b = pts[j];
        const c = pts[l];
        const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) * 0.5;
        if (area > bestArea) {
          bestArea = area;
          bestTri = [a, b, c];
        }
      }
    }
  }
  return bestTri;
}

/** Regularizes a triangle cleanly: snaps horizontal/vertical edges, right angles, and near-equilateral shapes */
function regularizeTriangle(verts: Pt2D[]): Pt2D[] {
  if (verts.length !== 3) return verts;
  const pts = verts.map((v) => ({ ...v }));

  const s0 = dist(pts[0], pts[1]);
  const s1 = dist(pts[1], pts[2]);
  const s2 = dist(pts[2], pts[0]);
  const avgS = (s0 + s1 + s2) / 3;

  // Check if nearly equilateral (all 3 sides within 11% of mean)
  const isNearEquilateral =
    avgS > 15 &&
    Math.abs(s0 - avgS) / avgS < 0.11 &&
    Math.abs(s1 - avgS) / avgS < 0.11 &&
    Math.abs(s2 - avgS) / avgS < 0.11;

  if (isNearEquilateral) {
    // Pick the edge closest to horizontal as the base
    const edges: [number, number][] = [
      [0, 1],
      [1, 2],
      [2, 0],
    ];
    let bestEdge = edges[0];
    let bestHorizDiff = Infinity;
    for (const [a, b] of edges) {
      const ang = Math.atan2(pts[b].y - pts[a].y, pts[b].x - pts[a].x);
      const diff = Math.min(Math.abs(ang), Math.abs(Math.PI - Math.abs(ang)));
      if (diff < bestHorizDiff) {
        bestHorizDiff = diff;
        bestEdge = [a, b];
      }
    }
    const [ia, ib] = bestEdge;
    const ic = 3 - ia - ib;
    let baseAngle = Math.atan2(pts[ib].y - pts[ia].y, pts[ib].x - pts[ia].x);
    if (bestHorizDiff * (180 / Math.PI) <= 10) {
      baseAngle = Math.abs(baseAngle) > Math.PI / 2 ? Math.PI : 0;
    }
    const midBase = {
      x: (pts[ia].x + pts[ib].x) / 2,
      y: (pts[ia].y + pts[ib].y) / 2,
    };
    const ux = Math.cos(baseAngle);
    const uy = Math.sin(baseAngle);
    const half = avgS / 2;
    const aNew = { x: midBase.x - ux * half, y: midBase.y - uy * half };
    const bNew = { x: midBase.x + ux * half, y: midBase.y + uy * half };
    // Preserve which side of the base vertex C lies on
    const sideSign =
      (pts[ic].x - midBase.x) * -uy + (pts[ic].y - midBase.y) * ux >= 0 ? 1 : -1;
    const h = (Math.sqrt(3) / 2) * avgS;
    const cNew = {
      x: midBase.x + -uy * h * sideSign,
      y: midBase.y + ux * h * sideSign,
    };
    return [aNew, bNew, cNew];
  }

  // Check if nearly a right triangle (one angle within ±7.5° of 90°)
  for (let i = 0; i < 3; i++) {
    const prev = pts[(i + 2) % 3];
    const curr = pts[i];
    const next = pts[(i + 1) % 3];
    const ang = cornerAngleDeg(prev, curr, next);
    if (Math.abs(ang - 90) <= 7.5) {
      // Snap the two legs of the right angle (and snap to H/V if close!)
      const leg1 = snapLineEndpoint(curr, prev, 7, false);
      const v1x = leg1.x - curr.x;
      const v1y = leg1.y - curr.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = dist(curr, next);
      if (l1 > 4 && l2 > 4) {
        const cross = v1x * (next.y - curr.y) - v1y * (next.x - curr.x);
        const sign = cross >= 0 ? 1 : -1;
        const perpX = (-v1y / l1) * sign;
        const perpY = (v1x / l1) * sign;
        const leg2 = { x: curr.x + perpX * l2, y: curr.y + perpY * l2 };
        const out = pts.slice();
        out[(i + 2) % 3] = leg1;
        out[(i + 1) % 3] = leg2;
        return out;
      }
    }
  }

  // Gently snap any nearly-horizontal base edge
  for (let i = 0; i < 3; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 3];
    const dy = Math.abs(b.y - a.y);
    const dx = Math.abs(b.x - a.x);
    if (dx > 20 && Math.atan2(dy, dx) * (180 / Math.PI) <= 5.5) {
      const avgY = (a.y + b.y) / 2;
      a.y = avgY;
      b.y = avgY;
      break;
    }
  }

  return pts;
}

/** Tests if a 4-vertex polygon is a clean Rhombus / Diamond (symmetric perpendicular diagonals) */
function tryFitDiamond(loop: readonly Pt2D[]): { corners: Pt2D[]; rms: number } | null {
  const b = computeBounds(loop);
  if (b.width < 18 || b.height < 18) return null;
  const cx = b.cx;
  const cy = b.cy;
  const rx = b.width / 2;
  const ry = b.height / 2;
  const corners: Pt2D[] = [
    { x: cx, y: cy - ry },
    { x: cx + rx, y: cy },
    { x: cx, y: cy + ry },
    { x: cx - rx, y: cy },
  ];
  const fit = evalPolygonFit(loop, corners, true);
  return { corners, rms: fit.rms };
}

/** Detects a single-stroke hand-drawn arrow (straight shaft + sharp barb or V-head at end) */
function tryRecognizeArrow(
  resampled: readonly Pt2D[],
  totalLen: number
): { start: Pt2D; end: Pt2D; score: number } | null {
  const n = resampled.length;
  if (n < 14 || totalLen < 42) return null;

  const start = resampled[0];

  // Scan for the farthest / sharpest tip point in the back 50% of the stroke
  let bestTipIdx = -1;
  let maxDistFromStart = 0;
  const minTipIdx = Math.floor(n * 0.45);
  const maxTipIdx = Math.floor(n * 0.90);

  for (let i = minTipIdx; i <= maxTipIdx; i++) {
    const d = dist(start, resampled[i]);
    if (d > maxDistFromStart) {
      maxDistFromStart = d;
      bestTipIdx = i;
    }
  }

  if (bestTipIdx < minTipIdx || maxDistFromStart < 34) return null;

  const tip = resampled[bestTipIdx];
  const shaftPts = resampled.slice(0, bestTipIdx + 1);
  const headPts = resampled.slice(bestTipIdx);
  const shaftPathLen = pathLength(shaftPts);
  const headPathLen = pathLength(headPts);

  // Shaft must be at least 48% of total stroke and genuinely straight
  if (shaftPathLen < totalLen * 0.48) return null;
  if (headPathLen < Math.max(10, maxDistFromStart * 0.09)) return null;
  if (headPathLen > maxDistFromStart * 1.15) return null;
  if (shaftPathLen / maxDistFromStart > 1.09) return null;

  let maxShaftErr = 0;
  let shaftSumSq = 0;
  for (let i = 0; i < shaftPts.length; i++) {
    const d = pointToSegmentDist(shaftPts[i], start, tip);
    if (d > maxShaftErr) maxShaftErr = d;
    shaftSumSq += d * d;
  }
  const shaftRms = Math.sqrt(shaftSumSq / shaftPts.length);
  if (maxShaftErr > Math.max(7.5, maxDistFromStart * 0.085)) return null;
  if (shaftRms > Math.max(4.5, maxDistFromStart * 0.04)) return null;

  // Head must travel backward relative to shaft direction & stay near the tip
  const ux = (tip.x - start.x) / maxDistFromStart;
  const uy = (tip.y - start.y) / maxDistFromStart;

  let maxHeadDistFromTip = 0;
  let maxBackwardProj = 0;
  let maxSideOffset = 0;
  for (let i = 1; i < headPts.length; i++) {
    const dx = headPts[i].x - tip.x;
    const dy = headPts[i].y - tip.y;
    const d = Math.hypot(dx, dy);
    if (d > maxHeadDistFromTip) maxHeadDistFromTip = d;
    // Projection backward along shaft (positive = moving back toward start)
    const back = -(dx * ux + dy * uy);
    if (back > maxBackwardProj) maxBackwardProj = back;
    const side = Math.abs(-dx * uy + dy * ux);
    if (side > maxSideOffset) maxSideOffset = side;
  }

  // Genuine arrowhead goes noticeably backward AND sideways, and isn't huge compared to shaft
  if (maxHeadDistFromTip < Math.max(9, maxDistFromStart * 0.07)) return null;
  if (maxHeadDistFromTip > maxDistFromStart * 0.52) return null;
  if (maxBackwardProj < maxHeadDistFromTip * 0.45) return null;
  if (maxSideOffset < Math.max(4.5, maxHeadDistFromTip * 0.20)) return null;

  // Also ensure the head stays mostly behind the tip (doesn't shoot far forward past tip)
  for (let i = 1; i < headPts.length; i++) {
    const fwd = (headPts[i].x - tip.x) * ux + (headPts[i].y - tip.y) * uy;
    if (fwd > Math.max(10, maxHeadDistFromTip * 0.35)) return null;
  }

  const snappedEnd = snapLineEndpoint(start, tip, 5.5, true);
  return {
    start,
    end: snappedEnd,
    score: shaftRms / Math.max(20, maxDistFromStart),
  };
}

/** Fits a quadratic Bezier B(t) = (1-t)² P0 + 2(1-t)t P1 + t² P2 with fixed endpoints */
function fitQuadraticCurve(
  resampled: readonly Pt2D[],
  totalLen: number
): { p0: Pt2D; p1: Pt2D; p2: Pt2D; rms: number; maxErr: number; sagitta: number } | null {
  const n = resampled.length;
  if (n < 10) return null;
  const p0 = resampled[0];
  const p2 = resampled[n - 1];
  const chord = dist(p0, p2);
  if (chord < 16) return null;

  // Least-squares optimal P1
  let numX = 0;
  let numY = 0;
  let den = 0;
  for (let i = 1; i < n - 1; i++) {
    const t = i / (n - 1);
    const omt = 1 - t;
    const w = 2 * omt * t;
    const rx = resampled[i].x - omt * omt * p0.x - t * t * p2.x;
    const ry = resampled[i].y - omt * omt * p0.y - t * t * p2.y;
    numX += w * rx;
    numY += w * ry;
    den += w * w;
  }
  if (den < 1e-6) return null;
  const p1: Pt2D = { x: numX / den, y: numY / den };

  // Measure curve sagitta (midpoint deflection from chord)
  const midCurve: Pt2D = {
    x: 0.25 * p0.x + 0.5 * p1.x + 0.25 * p2.x,
    y: 0.25 * p0.y + 0.5 * p1.y + 0.25 * p2.y,
  };
  const sagitta = pointToSegmentDist(midCurve, p0, p2);
  if (sagitta < Math.max(9, chord * 0.085)) return null;

  // Verify consistent curve side (reject S-curves / scribbles) & compute fitting error
  let sumSq = 0;
  let maxErr = 0;
  const ux = (p2.x - p0.x) / chord;
  const uy = (p2.y - p0.y) / chord;
  const mainSide = (midCurve.x - p0.x) * -uy + (midCurve.y - p0.y) * ux >= 0 ? 1 : -1;
  let oppositeCount = 0;

  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const omt = 1 - t;
    const bx = omt * omt * p0.x + 2 * omt * t * p1.x + t * t * p2.x;
    const by = omt * omt * p0.y + 2 * omt * t * p1.y + t * t * p2.y;
    const err = Math.hypot(resampled[i].x - bx, resampled[i].y - by);
    sumSq += err * err;
    if (err > maxErr) maxErr = err;

    const sideVal = ((resampled[i].x - p0.x) * -uy + (resampled[i].y - p0.y) * ux) * mainSide;
    if (sideVal < -Math.max(5, sagitta * 0.22)) {
      oppositeCount++;
    }
  }

  if (oppositeCount > Math.max(2, n * 0.08)) return null;

  const rms = Math.sqrt(sumSq / n);
  if (rms > Math.max(5.5, totalLen * 0.032) || maxErr > Math.max(12, totalLen * 0.072)) {
    return null;
  }

  return { p0, p1, p2, rms, maxErr, sagitta };
}

/** Detects crisp open polylines (e.g., right angle ∟, V-shape, 3-segment bracket) */
function tryRecognizeOpenPolyline(
  resampled: readonly Pt2D[],
  totalLen: number
): { vertices: Pt2D[]; rms: number } | null {
  const eps = Math.max(7, totalLen * 0.034);
  let verts = rdpSimplify(resampled, eps);
  if (verts.length < 3 || verts.length > 5) return null;

  // Merge nearly collinear interior vertices (> 148°)
  let changed = true;
  while (changed && verts.length > 2) {
    changed = false;
    for (let i = 1; i < verts.length - 1; i++) {
      if (cornerAngleDeg(verts[i - 1], verts[i], verts[i + 1]) > 148) {
        verts.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  if (verts.length < 3 || verts.length > 5) return null;

  // Every segment must have meaningful length & at least one genuinely crisp corner (< 132°)
  let minAngle = 180;
  for (let i = 1; i < verts.length - 1; i++) {
    const a = cornerAngleDeg(verts[i - 1], verts[i], verts[i + 1]);
    if (a < minAngle) minAngle = a;
  }
  if (minAngle > 132) return null;

  for (let i = 1; i < verts.length; i++) {
    if (dist(verts[i - 1], verts[i]) < Math.max(16, totalLen * 0.14)) {
      return null;
    }
  }

  const fit = evalPolygonFit(resampled, verts, false);
  if (fit.rms > Math.max(4.5, totalLen * 0.025) || fit.max > Math.max(10, totalLen * 0.055)) {
    return null;
  }

  // Gently snap each segment near H/V
  const snapped: Pt2D[] = [{ ...verts[0] }];
  for (let i = 1; i < verts.length; i++) {
    const prevOrig = verts[i - 1];
    const currOrig = verts[i];
    const prevSnap = snapped[i - 1];
    const shifted = {
      x: prevSnap.x + (currOrig.x - prevOrig.x),
      y: prevSnap.y + (currOrig.y - prevOrig.y),
    };
    snapped.push(snapLineEndpoint(prevSnap, shifted, 6, false));
  }

  return { vertices: snapped, rms: fit.rms };
}

// ==================== SNAP TO EXISTING SHAPES ====================

export function collectShapeSnapAnchors(existingStrokes: readonly Stroke[]): Pt2D[] {
  const anchors: Pt2D[] = [];
  for (let i = 0; i < existingStrokes.length; i++) {
    const s = existingStrokes[i];
    const pts = s.points;
    if (pts.length < 2) continue;

    if (s.tool === 'line' || s.tool === 'arrow') {
      anchors.push(pts[0], pts[pts.length - 1]);
    } else if (s.tool === 'rect') {
      const a = pts[0];
      const b = pts[pts.length - 1];
      const x1 = Math.min(a.x, b.x);
      const y1 = Math.min(a.y, b.y);
      const x2 = Math.max(a.x, b.x);
      const y2 = Math.max(a.y, b.y);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      anchors.push(
        { x: x1, y: y1 },
        { x: x2, y: y1 },
        { x: x2, y: y2 },
        { x: x1, y: y2 },
        { x: mx, y: y1 },
        { x: x2, y: my },
        { x: mx, y: y2 },
        { x: x1, y: my }
      );
    } else if (s.tool === 'ellipse') {
      const a = pts[0];
      const b = pts[pts.length - 1];
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const rx = Math.abs(b.x - a.x) / 2;
      const ry = Math.abs(b.y - a.y) / 2;
      const rot = ((s.shapeRotation ?? 0) * Math.PI) / 180;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      anchors.push(
        { x: cx + rx * cos, y: cy + rx * sin },
        { x: cx - rx * cos, y: cy - rx * sin },
        { x: cx - ry * sin, y: cy + ry * cos },
        { x: cx + ry * sin, y: cy - ry * cos }
      );
    } else if (s.tool === 'polygon') {
      for (let k = 0; k < pts.length; k++) {
        anchors.push(pts[k]);
      }
    } else if (s.tool === 'curve') {
      anchors.push(pts[0], pts[pts.length - 1]);
    }
  }
  return anchors;
}

export function findNearestShapeSnap(
  pt: Pt2D,
  anchors: readonly Pt2D[],
  snapRadius: number
): Pt2D | null {
  if (snapRadius <= 0 || anchors.length === 0) return null;
  let best: Pt2D | null = null;
  let bestDistSq = snapRadius * snapRadius;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const dx = a.x - pt.x;
    const dy = a.y - pt.y;
    const dSq = dx * dx + dy * dy;
    if (dSq <= bestDistSq) {
      bestDistSq = dSq;
      best = a;
    }
  }
  return best;
}

/** Builds clean isosceles triangle vertices when dragging with the classic Triangle tool */
export function buildDragTrianglePoints(start: Pt2D, end: Pt2D): StrokePoint[] {
  const x1 = Math.min(start.x, end.x);
  const x2 = Math.max(start.x, end.x);
  const y1 = Math.min(start.y, end.y);
  const y2 = Math.max(start.y, end.y);
  const midX = (x1 + x2) / 2;
  const pointingUp = end.y >= start.y;
  if (pointingUp) {
    return [
      toStrokePoint({ x: midX, y: y1 }),
      toStrokePoint({ x: x2, y: y2 }),
      toStrokePoint({ x: x1, y: y2 }),
    ];
  }
  return [
    toStrokePoint({ x: midX, y: y2 }),
    toStrokePoint({ x: x1, y: y1 }),
    toStrokePoint({ x: x2, y: y1 }),
  ];
}

// ==================== MAIN SHAPE RECOGNIZER ====================

/**
 * Recognizes a handwritten freehand stroke as a crisp geometric shape (GoodNotes-style):
 * Line, Arrow, Smooth Arc/Curve, Open Polyline, Circle, Ellipse (incl. rotated),
 * Square, Rectangle (incl. rotated), Triangle, Rhombus/Diamond, Quad, Pentagon, Hexagon.
 */
export function recognizeFreehandShape(
  rawStroke: Stroke,
  options?: ShapeRecognitionOptions
): RecognizedShapeResult | null {
  const pts = rawStroke.points;
  if (pts.length < 4) return null;

  const totalLen = pathLength(pts);
  const bounds = computeBounds(pts);
  if (totalLen < 22 || bounds.diag < 16) return null;

  const filled = Boolean(options?.filled);
  const isHighlighter = Boolean(options?.isHighlighter || rawStroke.tool === 'highlighter');
  const anchors =
    options?.snapRadius && options.snapRadius > 0 && options.existingStrokes
      ? collectShapeSnapAnchors(options.existingStrokes)
      : [];
  const snapR = options?.snapRadius ?? 0;

  const sampleCount = clamp(Math.round(totalLen / 4.5), 32, 84);
  const resampled = resamplePath(pts, sampleCount);
  const n = resampled.length;

  // 1. Detect closure (including intentional overshoot past starting point!)
  const rawEndDist = dist(resampled[0], resampled[n - 1]);
  let loopStart = 0;
  let loopEnd = n - 1;
  let minClosureDist = rawEndDist;

  // Search for near-self-intersection between first 22% and last 26% of stroke
  const headLimit = Math.max(2, Math.floor(n * 0.22));
  const tailStart = Math.min(n - 2, Math.floor(n * 0.72));
  for (let i = 0; i <= headLimit; i++) {
    for (let j = tailStart; j < n; j++) {
      if (j - i < Math.floor(n * 0.52)) continue;
      const d = dist(resampled[i], resampled[j]);
      if (d < minClosureDist) {
        minClosureDist = d;
        loopStart = i;
        loopEnd = j;
      }
    }
  }

  // Verify the stroke actually spans away from the start (not just back-and-forth line)
  const closedThreshold = Math.max(24, bounds.diag * 0.27);
  const loopSubpath = resampled.slice(loopStart, loopEnd + 1);
  const loopArea = Math.abs(polygonSignedArea(loopSubpath));
  const bboxArea = Math.max(1, bounds.width * bounds.height);
  const areaFillRatio = loopArea / bboxArea;

  const isClosed =
    minClosureDist <= closedThreshold &&
    totalLen >= bounds.diag * 1.95 &&
    areaFillRatio >= 0.16 &&
    Math.min(bounds.width, bounds.height) >= 14;

  const baseMeta = {
    id: rawStroke.id,
    color: rawStroke.color,
    width: rawStroke.width,
    opacity: rawStroke.opacity,
  };

  // ==================== OPEN SHAPES ====================
  if (!isClosed) {
    const startPt = resampled[0];
    const endPt = resampled[n - 1];
    const chord = dist(startPt, endPt);

    // 1A. Straight Line (checked first for crispness, also handles Highlighter Hold-to-Line!)
    if (chord >= 16) {
      let maxDev = 0;
      let sumSq = 0;
      for (let i = 0; i < n; i++) {
        const d = pointToSegmentDist(resampled[i], startPt, endPt);
        if (d > maxDev) maxDev = d;
        sumSq += d * d;
      }
      const rms = Math.sqrt(sumSq / n);
      const linearity = totalLen / chord;

      if (
        linearity <= 1.075 &&
        maxDev <= Math.max(6, chord * 0.052) &&
        rms <= Math.max(3.6, chord * 0.028)
      ) {
        let p0 = startPt;
        let p1 = snapLineEndpoint(p0, endPt, 5.5, true);
        let snappedAnchor: Pt2D | null = null;
        if (anchors.length > 0 && !isHighlighter) {
          const snap0 = findNearestShapeSnap(p0, anchors, snapR);
          if (snap0) {
            p0 = snap0;
            snappedAnchor = snap0;
          }
          const snap1 = findNearestShapeSnap(p1, anchors, snapR);
          if (snap1) {
            p1 = snap1;
            snappedAnchor = snap1;
          }
        }
        return {
          kind: 'line',
          label: 'Linie',
          confidence: clamp(1 - rms / Math.max(10, chord * 0.06), 0.7, 0.99),
          snappedAnchor,
          stroke: {
            ...baseMeta,
            tool: isHighlighter ? 'highlighter' : 'line',
            points: [toStrokePoint(p0), toStrokePoint(p1)],
          },
        };
      }
    }

    // For highlighter hold-to-shape, if it wasn't a straight line, check if it's almost straight (slightly wavy underline)
    if (isHighlighter && chord >= 24 && totalLen / chord <= 1.18) {
      const p1 = snapLineEndpoint(startPt, endPt, 6.5, false);
      return {
        kind: 'line',
        label: 'Linie',
        confidence: 0.85,
        stroke: {
          ...baseMeta,
          tool: 'highlighter',
          points: [toStrokePoint(startPt), toStrokePoint(p1)],
        },
      };
    }

    // 1B. Single-Stroke Arrow
    const arrowHit = tryRecognizeArrow(resampled, totalLen);
    if (arrowHit) {
      let p0 = arrowHit.start;
      let p1 = arrowHit.end;
      let snappedAnchor: Pt2D | null = null;
      if (anchors.length > 0) {
        const snap0 = findNearestShapeSnap(p0, anchors, snapR);
        if (snap0) {
          p0 = snap0;
          snappedAnchor = snap0;
        }
        const snap1 = findNearestShapeSnap(p1, anchors, snapR);
        if (snap1) {
          p1 = snap1;
          snappedAnchor = snap1;
        }
      }
      return {
        kind: 'arrow',
        label: 'Pfeil',
        confidence: clamp(1 - arrowHit.score * 6, 0.72, 0.97),
        snappedAnchor,
        stroke: {
          ...baseMeta,
          tool: 'arrow',
          points: [toStrokePoint(p0), toStrokePoint(p1)],
        },
      };
    }

    // 1C. Compare Open Polyline (sharp corners like L / V / bracket) vs. Smooth Curve/Arc
    const polylineHit = tryRecognizeOpenPolyline(resampled, totalLen);
    const curveHit = fitQuadraticCurve(resampled, totalLen);

    if (polylineHit && (!curveHit || polylineHit.rms <= curveHit.rms * 0.95)) {
      const verts = polylineHit.vertices.slice();
      let snappedAnchor: Pt2D | null = null;
      if (anchors.length > 0) {
        const snap0 = findNearestShapeSnap(verts[0], anchors, snapR);
        if (snap0) {
          verts[0] = snap0;
          snappedAnchor = snap0;
        }
        const snapLast = findNearestShapeSnap(verts[verts.length - 1], anchors, snapR);
        if (snapLast) {
          verts[verts.length - 1] = snapLast;
          snappedAnchor = snapLast;
        }
      }
      return {
        kind: 'polyline',
        label: 'Linienzug',
        confidence: clamp(1 - polylineHit.rms / Math.max(12, totalLen * 0.04), 0.7, 0.96),
        snappedAnchor,
        stroke: {
          ...baseMeta,
          tool: 'polygon',
          closed: false,
          points: verts.map(toStrokePoint),
        },
      };
    }

    if (curveHit) {
      let p0 = curveHit.p0;
      let p2 = curveHit.p2;
      let snappedAnchor: Pt2D | null = null;
      if (anchors.length > 0) {
        const snap0 = findNearestShapeSnap(p0, anchors, snapR);
        if (snap0) {
          p0 = snap0;
          snappedAnchor = snap0;
        }
        const snap2 = findNearestShapeSnap(p2, anchors, snapR);
        if (snap2) {
          p2 = snap2;
          snappedAnchor = snap2;
        }
      }
      return {
        kind: 'curve',
        label: 'Bogen',
        confidence: clamp(1 - curveHit.rms / Math.max(12, totalLen * 0.04), 0.7, 0.96),
        snappedAnchor,
        stroke: {
          ...baseMeta,
          tool: 'curve',
          points: [toStrokePoint(p0), toStrokePoint(curveHit.p1), toStrokePoint(p2)],
        },
      };
    }

    return null;
  }

  // ==================== CLOSED SHAPES ====================
  const rawLoop = resamplePath(loopSubpath, 64);
  const cleanLoop = lightSmooth(rawLoop, true);
  const avgRadius = Math.max(12, (bounds.width + bounds.height) / 4);

  interface Candidate {
    kind: RecognizedShapeKind;
    label: string;
    score: number; // lower is better (normalized RMS error * complexity weight)
    rawNormRms: number;
    stroke: Stroke;
  }

  const candidates: Candidate[] = [];

  // Candidate 1: Circle & Ellipse
  const ellipseFit = fitEllipseAndCircle(cleanLoop);
  const aspectEllipse =
    Math.min(ellipseFit.rx, ellipseFit.ry) / Math.max(1, Math.max(ellipseFit.rx, ellipseFit.ry));
  const normCircleRms = ellipseFit.circleRms / avgRadius;
  const normEllipseRms = ellipseFit.ellipseRms / avgRadius;

  const isCircleLike =
    aspectEllipse >= 0.85 &&
    normCircleRms <= 0.165 &&
    normCircleRms <= normEllipseRms * 1.55 + 0.016;

  if (isCircleLike) {
    const r = ellipseFit.circleR;
    candidates.push({
      kind: 'circle',
      label: 'Kreis',
      rawNormRms: normCircleRms,
      score: normCircleRms * 0.94,
      stroke: {
        ...baseMeta,
        tool: 'ellipse',
        ...(filled ? { filled: true } : {}),
        points: [
          toStrokePoint({ x: ellipseFit.cx - r, y: ellipseFit.cy - r }),
          toStrokePoint({ x: ellipseFit.cx + r, y: ellipseFit.cy + r }),
        ],
      },
    });
  } else if (normEllipseRms <= 0.165) {
    const rotDeg = Math.round(((ellipseFit.rotRad * 180) / Math.PI) * 10) / 10;
    const isAxisAligned = Math.abs(rotDeg) < 0.5 || Math.abs(Math.abs(rotDeg) - 180) < 0.5;
    candidates.push({
      kind: 'ellipse',
      label: 'Ellipse',
      rawNormRms: normEllipseRms,
      score: normEllipseRms * 1.0,
      stroke: {
        ...baseMeta,
        tool: 'ellipse',
        ...(filled ? { filled: true } : {}),
        ...(!isAxisAligned ? { shapeRotation: rotDeg } : {}),
        points: [
          toStrokePoint({ x: ellipseFit.cx - ellipseFit.rx, y: ellipseFit.cy - ellipseFit.ry }),
          toStrokePoint({ x: ellipseFit.cx + ellipseFit.rx, y: ellipseFit.cy + ellipseFit.ry }),
        ],
      },
    });
  }

  // Candidate 2: Oriented Rectangle / Square (direct OBB fit — handles rounded hand-drawn corners!)
  const obb = fitMinAreaRectangle(rawLoop);
  const obbFit = evalPolygonFit(rawLoop, obb.corners, true);
  const normRectRms = obbFit.rms / avgRadius;
  if (normRectRms <= 0.155) {
    const isNearAxis = Math.abs(obb.angleRad) < 1e-3;
    const aspectRect = Math.min(obb.width, obb.height) / Math.max(1, Math.max(obb.width, obb.height));
    const isSquare = aspectRect >= 0.87;
    const isRotated45Square =
      isSquare && Math.abs(Math.abs(obb.angleRad) - Math.PI / 4) < 0.12;

    if (isNearAxis) {
      let w = obb.width;
      let h = obb.height;
      if (isSquare) {
        const s = (w + h) / 2;
        w = s;
        h = s;
      }
      candidates.push({
        kind: isSquare ? 'square' : 'rect',
        label: isSquare ? 'Quadrat' : 'Rechteck',
        rawNormRms: normRectRms,
        score: normRectRms * 0.92,
        stroke: {
          ...baseMeta,
          tool: 'rect',
          ...(filled ? { filled: true } : {}),
          points: [
            toStrokePoint({ x: obb.cx - w / 2, y: obb.cy - h / 2 }),
            toStrokePoint({ x: obb.cx + w / 2, y: obb.cy + h / 2 }),
          ],
        },
      });
    } else {
      // Rotated rectangle (or 45° diamond-square)
      let corners = obb.corners;
      if (isSquare) {
        const half = (obb.width + obb.height) / 4;
        const cos = Math.cos(obb.angleRad);
        const sin = Math.sin(obb.angleRad);
        const toW = (u: number, v: number): Pt2D => ({
          x: obb.cx + u * cos - v * sin,
          y: obb.cy + u * sin + v * cos,
        });
        corners = [toW(-half, -half), toW(half, -half), toW(half, half), toW(-half, half)];
      }
      candidates.push({
        kind: isRotated45Square ? 'diamond' : isSquare ? 'square' : 'rect',
        label: isRotated45Square ? 'Raute' : isSquare ? 'Quadrat' : 'Rechteck',
        rawNormRms: normRectRms,
        score: normRectRms * 0.95,
        stroke: {
          ...baseMeta,
          tool: 'polygon',
          closed: true,
          ...(filled ? { filled: true } : {}),
          points: corners.map(toStrokePoint),
        },
      });
    }
  }

  // Candidate 3: Rhombus / Diamond (symmetric vertical/horizontal diamond)
  const diamondHit = tryFitDiamond(rawLoop);
  if (diamondHit) {
    const normDiaRms = diamondHit.rms / avgRadius;
    if (normDiaRms <= 0.14) {
      candidates.push({
        kind: 'diamond',
        label: 'Raute',
        rawNormRms: normDiaRms,
        score: normDiaRms * 0.96,
        stroke: {
          ...baseMeta,
          tool: 'polygon',
          closed: true,
          ...(filled ? { filled: true } : {}),
          points: diamondHit.corners.map(toStrokePoint),
        },
      });
    }
  }

  // Candidate 4: Triangle (both from RDP AND max-area inscribed triangle!)
  const bestInscribedTri = fitBestTriangle(rawLoop);
  if (bestInscribedTri) {
    const triFit = evalPolygonFit(rawLoop, bestInscribedTri, true);
    const normTriRms = triFit.rms / avgRadius;
    if (normTriRms <= 0.155) {
      const regTri = regularizeTriangle(bestInscribedTri);
      const regFit = evalPolygonFit(rawLoop, regTri, true);
      const useTri = regFit.rms <= triFit.rms * 1.45 ? regTri : bestInscribedTri;
      candidates.push({
        kind: 'triangle',
        label: 'Dreieck',
        rawNormRms: normTriRms,
        score: normTriRms * 0.93,
        stroke: {
          ...baseMeta,
          tool: 'polygon',
          closed: true,
          ...(filled ? { filled: true } : {}),
          points: useTri.map(toStrokePoint),
        },
      });
    }
  }

  // Candidate 5: General Polygons (3, 4, 5, 6 corners via multi-epsilon closed RDP on sharp rawLoop)
  const epsLevels = [0.015, 0.022, 0.032, 0.044];
  for (const epsFrac of epsLevels) {
    const verts = extractClosedPolygonVertices(rawLoop, epsFrac);
    const k = verts.length;
    if (k < 3 || k > 6) continue;

    // Ensure every corner is genuinely distinct (not just a smooth circle approximated by segments!)
    let sharpestCorner = 180;
    let avgCorner = 0;
    for (let i = 0; i < k; i++) {
      const prev = verts[(i - 1 + k) % k];
      const curr = verts[i];
      const next = verts[(i + 1) % k];
      const a = cornerAngleDeg(prev, curr, next);
      if (a < sharpestCorner) sharpestCorner = a;
      avgCorner += a;
    }
    avgCorner /= k;

    const polyFit = evalPolygonFit(rawLoop, verts, true);
    const normPolyRms = polyFit.rms / avgRadius;

    if (k === 3 && normPolyRms <= 0.155) {
      const regTri = regularizeTriangle(verts);
      const regFit = evalPolygonFit(rawLoop, regTri, true);
      const useTri = regFit.rms <= polyFit.rms * 1.45 ? regTri : verts;
      candidates.push({
        kind: 'triangle',
        label: 'Dreieck',
        rawNormRms: normPolyRms,
        score: normPolyRms * 0.93,
        stroke: {
          ...baseMeta,
          tool: 'polygon',
          closed: true,
          ...(filled ? { filled: true } : {}),
          points: useTri.map(toStrokePoint),
        },
      });
    } else if (k === 4 && normPolyRms <= 0.145) {
      // General quad (trapezoid / parallelogram)
      candidates.push({
        kind: 'quad',
        label: 'Viereck',
        rawNormRms: normPolyRms,
        score: normPolyRms * 1.04,
        stroke: {
          ...baseMeta,
          tool: 'polygon',
          closed: true,
          ...(filled ? { filled: true } : {}),
          points: verts.map(toStrokePoint),
        },
      });
    } else if (k === 5 && normPolyRms <= 0.12 && normPolyRms < normEllipseRms * 0.78) {
      // Pentagon only wins when clearly more angular than an ellipse/circle!
      candidates.push({
        kind: 'pentagon',
        label: 'Fünfeck',
        rawNormRms: normPolyRms,
        score: normPolyRms * 1.12,
        stroke: {
          ...baseMeta,
          tool: 'polygon',
          closed: true,
          ...(filled ? { filled: true } : {}),
          points: verts.map(toStrokePoint),
        },
      });
    } else if (
      k === 6 &&
      normPolyRms <= 0.105 &&
      normPolyRms < normEllipseRms * 0.68 &&
      sharpestCorner < 135 &&
      avgCorner < 130
    ) {
      candidates.push({
        kind: 'hexagon',
        label: 'Sechseck',
        rawNormRms: normPolyRms,
        score: normPolyRms * 1.16,
        stroke: {
          ...baseMeta,
          tool: 'polygon',
          closed: true,
          ...(filled ? { filled: true } : {}),
          points: verts.map(toStrokePoint),
        },
      });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => a.score - b.score);
  const winner = candidates[0];
  const maxAllowed = options?.mode === 'auto' ? 0.165 : 0.155;
  if (winner.rawNormRms > maxAllowed) return null;

  return {
    kind: winner.kind,
    label: winner.label,
    stroke: winner.stroke,
    confidence: clamp(1 - winner.rawNormRms * 4.2, 0.55, 0.99),
  };
}

// ==================== LIVE INTERACTIVE ADJUSTMENT WHILE HOLDING ====================

function getShapeCenter(stroke: Stroke): Pt2D {
  const b = getStrokeBounds(stroke);
  if (b) {
    return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  }
  const p0 = stroke.points[0] ?? { x: 0, y: 0 };
  return { x: p0.x, y: p0.y };
}

export function createSnappedShapeSession(
  recognized: RecognizedShapeResult,
  cursor: Pt2D,
  nowMs = performance.now()
): SnappedShapeSession {
  const center = getShapeCenter(recognized.stroke);
  const initialRadius = Math.max(16, dist(center, cursor));
  const initialAngle = Math.atan2(cursor.y - center.y, cursor.x - center.x);

  return {
    kind: recognized.kind,
    label: recognized.label,
    snappedAtMs: nowMs,
    baseStroke: {
      ...recognized.stroke,
      points: recognized.stroke.points.map((p) => ({ ...p })),
    },
    currentStroke: {
      ...recognized.stroke,
      points: recognized.stroke.points.map((p) => ({ ...p })),
    },
    center,
    snapCursor: { x: cursor.x, y: cursor.y },
    initialRadius,
    initialAngle,
    basePoints: recognized.stroke.points.map((p) => ({ x: p.x, y: p.y })),
    baseRotationDeg: recognized.stroke.shapeRotation ?? 0,
    activeSnapPoint: recognized.snappedAnchor ?? null,
  };
}

/**
 * Updates a snapped shape interactively while the user keeps holding & dragging the stylus/mouse!
 * - Lines & Arrows: live endpoint aiming with 45°/90° angle snap + snap-to-other-shapes
 * - Curves: live endpoint & proportional arc stretch
 * - Closed shapes (Circle, Ellipse, Rect, Triangle, Polygon): smooth center-anchored scale + rotation
 */
export function updateSnappedShapeSession(
  session: SnappedShapeSession,
  cursor: Pt2D,
  snapAnchors: readonly Pt2D[],
  snapRadius: number
): Stroke {
  const base = session.baseStroke;
  session.activeSnapPoint = null;

  // 1. Lines, Arrows, and Highlighter straight lines: drag endpoint live!
  if (
    (base.tool === 'line' || base.tool === 'arrow' || base.tool === 'highlighter') &&
    session.basePoints.length >= 2
  ) {
    const start = session.basePoints[0];
    let target = snapLineEndpoint(start, cursor, 4.5, true);
    if (base.tool !== 'highlighter' && snapRadius > 0 && snapAnchors.length > 0) {
      const snapped = findNearestShapeSnap(cursor, snapAnchors, snapRadius);
      if (snapped) {
        target = snapped;
        session.activeSnapPoint = snapped;
      }
    }
    session.currentStroke = {
      ...base,
      points: [toStrokePoint(start), toStrokePoint(target)],
    };
    return session.currentStroke;
  }

  // 2. Smooth Curve / Arc: drag endpoint & transform control point proportionally!
  if (base.tool === 'curve' && session.basePoints.length >= 3) {
    const p0 = session.basePoints[0];
    const origP1 = session.basePoints[1];
    const origP2 = session.basePoints[2];
    let p2 = cursor;
    if (snapRadius > 0 && snapAnchors.length > 0) {
      const snapped = findNearestShapeSnap(cursor, snapAnchors, snapRadius);
      if (snapped) {
        p2 = snapped;
        session.activeSnapPoint = snapped;
      }
    }

    const origDx = origP2.x - p0.x;
    const origDy = origP2.y - p0.y;
    const origLen = Math.max(8, Math.hypot(origDx, origDy));
    const newDx = p2.x - p0.x;
    const newDy = p2.y - p0.y;
    const newLen = Math.max(8, Math.hypot(newDx, newDy));
    const scale = newLen / origLen;
    const rot = Math.atan2(newDy, newDx) - Math.atan2(origDy, origDx);
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const relX = origP1.x - p0.x;
    const relY = origP1.y - p0.y;
    const p1: Pt2D = {
      x: p0.x + (relX * cos - relY * sin) * scale,
      y: p0.y + (relX * sin + relY * cos) * scale,
    };
    session.currentStroke = {
      ...base,
      points: [toStrokePoint(p0), toStrokePoint(p1), toStrokePoint(p2)],
    };
    return session.currentStroke;
  }

  // 3. Closed shapes (Circle, Ellipse, Rect, Triangle, Polygon) & Polylines: scale + rotate around center!
  const c = session.center;
  const currR = dist(c, cursor);
  const scale = clamp(currR / Math.max(16, session.initialRadius), 0.2, 5.5);
  let deltaRad = normalizeAngleRad(
    Math.atan2(cursor.y - c.y, cursor.x - c.x) - session.initialAngle
  );
  const deltaDeg = (deltaRad * 180) / Math.PI;

  // Keep axis-aligned shapes locked upright for pure radial resizing unless user intentionally rotates > 8°
  if (Math.abs(deltaDeg) < 8) {
    deltaRad = 0;
  } else {
    // Gentle snap to 45° increments while rotating
    const step = Math.PI / 4;
    const nearest = Math.round(deltaRad / step) * step;
    if (Math.abs(normalizeAngleRad(deltaRad - nearest)) * (180 / Math.PI) <= 4) {
      deltaRad = nearest;
    }
  }

  if (base.tool === 'ellipse' && session.basePoints.length >= 2) {
    const a = session.basePoints[0];
    const b = session.basePoints[1];
    const rx = (Math.abs(b.x - a.x) / 2) * scale;
    const ry = (Math.abs(b.y - a.y) / 2) * scale;
    const isCircle = Math.abs(rx - ry) < 1;
    const nextRotDeg = isCircle
      ? 0
      : Math.round((session.baseRotationDeg + (deltaRad * 180) / Math.PI) * 10) / 10;
    const keepRot = !isCircle && Math.abs(nextRotDeg % 180) > 0.5;
    session.currentStroke = {
      ...base,
      shapeRotation: keepRot ? nextRotDeg : undefined,
      points: [
        toStrokePoint({ x: c.x - rx, y: c.y - ry }),
        toStrokePoint({ x: c.x + rx, y: c.y + ry }),
      ],
    };
    return session.currentStroke;
  }

  if (base.tool === 'rect' && session.basePoints.length >= 2) {
    const a = session.basePoints[0];
    const b = session.basePoints[1];
    const hw = (Math.abs(b.x - a.x) / 2) * scale;
    const hh = (Math.abs(b.y - a.y) / 2) * scale;

    if (Math.abs(deltaRad) < 1e-3) {
      session.currentStroke = {
        ...base,
        tool: 'rect',
        points: [
          toStrokePoint({ x: c.x - hw, y: c.y - hh }),
          toStrokePoint({ x: c.x + hw, y: c.y + hh }),
        ],
      };
      return session.currentStroke;
    }

    // Smoothly rotate rectangle as a 4-vertex closed polygon!
    const cos = Math.cos(deltaRad);
    const sin = Math.sin(deltaRad);
    const localCorners: Pt2D[] = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
    session.currentStroke = {
      ...base,
      tool: 'polygon',
      closed: true,
      points: localCorners.map((lc) =>
        toStrokePoint({
          x: c.x + lc.x * cos - lc.y * sin,
          y: c.y + lc.x * sin + lc.y * cos,
        })
      ),
    };
    return session.currentStroke;
  }

  // Polygon / Polyline
  const cos = Math.cos(deltaRad);
  const sin = Math.sin(deltaRad);
  session.currentStroke = {
    ...base,
    points: session.basePoints.map((pt) => {
      const dx = (pt.x - c.x) * scale;
      const dy = (pt.y - c.y) * scale;
      return toStrokePoint({
        x: c.x + dx * cos - dy * sin,
        y: c.y + dx * sin + dy * cos,
      });
    }),
  };
  return session.currentStroke;
}

// ==================== LIVE CANVAS SNAP FEEDBACK RENDERING ====================

/**
 * Renders the snapped shape on the live canvas with a subtle GoodNotes-style snap pulse,
 * optional endpoint snap indicator ring, and a compact floating shape-name badge.
 * Returns `true` if the pulse animation is still running and needs another rAF frame.
 */
export function renderSnappedShapePreview(
  ctx: CanvasRenderingContext2D,
  session: SnappedShapeSession,
  paperConfig: PaperConfig,
  theme: ThemeMode,
  invZoom: number,
  nowMs = performance.now(),
  minLabelY?: number
): boolean {
  const stroke = session.currentStroke;
  const elapsed = Math.max(0, nowMs - session.snappedAtMs);
  const pulseDuration = 300;
  const pulseProgress = Math.min(1, elapsed / pulseDuration);

  // 1. Subtle snap glow pulse right after conversion (no shadowBlur for WebKit speed!)
  if (pulseProgress < 1) {
    const ease = 1 - pulseProgress;
    const glowStroke: Stroke = {
      ...stroke,
      filled: false,
      color: '#6366f1',
      width: stroke.width + (6 + 5 * pulseProgress) * invZoom,
      opacity: 0.34 * ease,
    };
    drawStroke(ctx, glowStroke, paperConfig, theme);
  }

  // 2. Crisp actual snapped shape
  drawStroke(ctx, stroke, paperConfig, theme);

  // 3. Snap-to-other-shape magnetic ring indicator
  if (session.activeSnapPoint) {
    drawSnapAnchorIndicator(ctx, session.activeSnapPoint, invZoom);
  }

  // 4. Compact floating recognition badge just above (or below) the shape while holding
  const bounds = getStrokeBounds(stroke);
  if (bounds) {
    const fontSize = Math.max(10, 11.5 * invZoom);
    const padX = 9 * invZoom;
    const dotSpace = 10 * invZoom;
    const pillH = 22 * invZoom;
    const labelText = `${session.label} · Ziehen zum Anpassen`;

    ctx.save();
    ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`;
    const textW = ctx.measureText(labelText).width;
    const pillW = textW + padX * 2 + dotSpace;
    const px = (bounds.minX + bounds.maxX) / 2 - pillW / 2;
    let py = bounds.minY - pillH - 10 * invZoom;
    if (minLabelY !== undefined && py < minLabelY) {
      py = bounds.maxY + 10 * invZoom;
    }

    const accent = resolveStrokeColor(stroke.color, paperConfig, theme);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.roundRect(px, py, pillW, pillH, pillH / 2);
    ctx.fill();

    // Accent dot inside pill
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(px + padX + 2.5 * invZoom, py + pillH / 2, 3.2 * invZoom, 0, TWO_PI);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(labelText, px + padX + dotSpace, py + pillH / 2 + 0.5 * invZoom);
    ctx.restore();
  }

  return pulseProgress < 1;
}

export function drawSnapAnchorIndicator(
  ctx: CanvasRenderingContext2D,
  pt: Pt2D,
  invZoom: number
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, 7.5 * invZoom, 0, TWO_PI);
  ctx.fillStyle = 'rgba(99, 102, 241, 0.22)';
  ctx.fill();
  ctx.strokeStyle = '#6366f1';
  ctx.lineWidth = 2 * invZoom;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(pt.x, pt.y, 2.8 * invZoom, 0, TWO_PI);
  ctx.fillStyle = '#6366f1';
  ctx.fill();
  ctx.restore();
}

import { createSignal } from 'solid-js';
import type {
  CanvasFontFamily,
  CanvasImageItem,
  CanvasPage,
  CanvasSnapshot,
  CanvasTextItem,
  PdfTextSpan,
  Stroke,
  ThemeMode,
} from '../types';
import {
  cropBackgroundImageRect,
  drawCanvasImage,
  drawCanvasText,
  drawStroke,
  getStrokeBounds,
  isPointHittingImage,
  isPointHittingStroke,
  isPointHittingText,
  measureCanvasTextBounds,
} from './canvasRenderer';
import { generateId } from './storage';

export interface LassoPoint {
  x: number;
  y: number;
}

/** Layer filter for Lasso selection (matches Export dialog layer categories) */
export interface LassoLayerFilter {
  /** Stift & Formen (all non-highlighter strokes) */
  strokes: boolean;
  /** Textmarker (highlighter strokes) */
  highlighter: boolean;
  /** Texte (Canvas text boxes & PDF text capture) */
  texts: boolean;
  /** Bilder (movable Canvas images) */
  images: boolean;
  /** Hintergrund (cropped cutout from locked PDF / image background) */
  background: boolean;
}

export const DEFAULT_LASSO_LAYERS: LassoLayerFilter = {
  strokes: true,
  highlighter: true,
  texts: true,
  images: true,
  background: false,
};

export function isLassoLayerFilterCustom(layers: LassoLayerFilter): boolean {
  return (
    layers.strokes !== DEFAULT_LASSO_LAYERS.strokes ||
    layers.highlighter !== DEFAULT_LASSO_LAYERS.highlighter ||
    layers.texts !== DEFAULT_LASSO_LAYERS.texts ||
    layers.images !== DEFAULT_LASSO_LAYERS.images ||
    layers.background !== DEFAULT_LASSO_LAYERS.background
  );
}

export function countActiveLassoLayers(layers: LassoLayerFilter): number {
  return (
    (layers.strokes ? 1 : 0) +
    (layers.highlighter ? 1 : 0) +
    (layers.texts ? 1 : 0) +
    (layers.images ? 1 : 0) +
    (layers.background ? 1 : 0)
  );
}

/** Temporary cutout from a locked PDF or image background, ready to copy, duplicate, or lift & move */
export interface LassoBackgroundSnippet {
  bounds: LassoBounds;
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  name: string;
  opacity: number;
}

export interface LassoSelection {
  pageId: string;
  strokeIds: string[];
  textIds: string[];
  imageIds: string[];
  /** Optional cropped cutout from `page.backgroundImage` (PDF or background image) */
  backgroundSnippet?: LassoBackgroundSnippet | null;
}

export interface PdfLassoSelection {
  pageId: string;
  spans: PdfTextSpan[];
  text: string;
  bounds: LassoBounds;
  /** Dominant logical font size extracted from the captured PDF spans */
  fontSize: number;
  /** Logical wrap width matching the captured PDF text block */
  maxWidth: number;
  /** Raw polygon bounding box (used if user switches to background image cutout) */
  rawPolyBounds: LassoBounds;
}

export interface LassoBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LassoTransform {
  dx: number;
  dy: number;
  /** Proportional scale factor (corner handles nw/ne/sw/se) */
  scale: number;
  /** Horizontal-only scale factor (side handles w/e; defaults to 1) */
  scaleX?: number;
  anchorX: number;
  anchorY: number;
}

export interface LassoClipboardData {
  strokes: Stroke[];
  texts: CanvasTextItem[];
  images: CanvasImageItem[];
  bounds: LassoBounds;
  sourcePageId: string;
}

export const IDENTITY_LASSO_TRANSFORM: LassoTransform = {
  dx: 0,
  dy: 0,
  scale: 1,
  scaleX: 1,
  anchorX: 0,
  anchorY: 0,
};

// Shared across tabs, pages, and notes so users can copy/cut & paste selections anywhere
const [lassoClipboard, setLassoClipboard] = createSignal<LassoClipboardData | null>(null);
export { lassoClipboard as getLassoClipboard, setLassoClipboard };

export function getLassoItemCount(selection: LassoSelection | null): number {
  if (!selection) return 0;
  return (
    selection.strokeIds.length +
    selection.textIds.length +
    selection.imageIds.length +
    (selection.backgroundSnippet ? 1 : 0)
  );
}

export function isLassoSelectionEmpty(selection: LassoSelection | null): boolean {
  return getLassoItemCount(selection) === 0;
}

export function formatLassoCountLabel(count: number): string {
  return count === 1 ? '1 Element' : `${count} Elemente`;
}

export function isPointInPolygon(
  pt: LassoPoint,
  polygon: readonly LassoPoint[]
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function getPolygonBounds(polygon: readonly LassoPoint[]): LassoBounds | null {
  if (polygon.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function boundsOverlap(a: LassoBounds, b: LassoBounds): boolean {
  return !(
    a.x + a.width < b.x ||
    a.x > b.x + b.width ||
    a.y + a.height < b.y ||
    a.y > b.y + b.height
  );
}

function isStrokeSelectedByLasso(
  stroke: Stroke,
  polygon: readonly LassoPoint[],
  polyBounds: LassoBounds
): boolean {
  const pts = stroke.points;
  if (pts.length === 0) return false;

  const sb = getStrokeBounds(stroke);
  if (
    sb &&
    !boundsOverlap(polyBounds, {
      x: sb.minX,
      y: sb.minY,
      width: sb.maxX - sb.minX,
      height: sb.maxY - sb.minY,
    })
  ) {
    return false;
  }

  if (stroke.tool === 'rect' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const x1 = Math.min(start.x, end.x);
    const y1 = Math.min(start.y, end.y);
    const x2 = Math.max(start.x, end.x);
    const y2 = Math.max(start.y, end.y);
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    if (isPointInPolygon({ x: cx, y: cy }, polygon)) return true;

    const samples: LassoPoint[] = [
      { x: x1, y: y1 },
      { x: cx, y: y1 },
      { x: x2, y: y1 },
      { x: x2, y: cy },
      { x: x2, y: y2 },
      { x: cx, y: y2 },
      { x: x1, y: y2 },
      { x: x1, y: cy },
    ];
    let hits = 0;
    for (const s of samples) {
      if (isPointInPolygon(s, polygon)) hits++;
    }
    return hits >= 3;
  }

  if (stroke.tool === 'ellipse' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const cx = (start.x + end.x) / 2;
    const cy = (start.y + end.y) / 2;
    const rx = Math.abs(end.x - start.x) / 2;
    const ry = Math.abs(end.y - start.y) / 2;
    const rotRad = ((stroke.shapeRotation ?? 0) * Math.PI) / 180;
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    if (isPointInPolygon({ x: cx, y: cy }, polygon)) return true;

    let hits = 0;
    const total = 12;
    for (let i = 0; i < total; i++) {
      const a = (i / total) * Math.PI * 2;
      const lx = Math.cos(a) * rx;
      const ly = Math.sin(a) * ry;
      if (
        isPointInPolygon(
          { x: cx + lx * cosR - ly * sinR, y: cy + lx * sinR + ly * cosR },
          polygon
        )
      ) {
        hits++;
      }
    }
    return hits >= 4;
  }

  if (stroke.tool === 'polygon' && pts.length >= 2) {
    const isClosed = stroke.closed !== false && pts.length >= 3;
    if (isClosed) {
      let cx = 0;
      let cy = 0;
      for (const p of pts) {
        cx += p.x;
        cy += p.y;
      }
      if (isPointInPolygon({ x: cx / pts.length, y: cy / pts.length }, polygon)) {
        return true;
      }
    }
    const samples: LassoPoint[] = [];
    for (let i = 0; i < pts.length; i++) {
      samples.push({ x: pts[i].x, y: pts[i].y });
      const next = i + 1 < pts.length ? pts[i + 1] : isClosed ? pts[0] : null;
      if (next) {
        samples.push({ x: (pts[i].x + next.x) / 2, y: (pts[i].y + next.y) / 2 });
      }
    }
    let hits = 0;
    for (const s of samples) {
      if (isPointInPolygon(s, polygon)) hits++;
    }
    return hits >= Math.max(2, Math.ceil(samples.length * 0.35));
  }

  if (stroke.tool === 'curve' && pts.length >= 3) {
    const p0 = pts[0];
    const p1 = pts[1];
    const p2 = pts[2];
    const total = 11;
    let hits = 0;
    for (let i = 0; i < total; i++) {
      const t = i / (total - 1);
      const omt = 1 - t;
      const x = omt * omt * p0.x + 2 * omt * t * p1.x + t * t * p2.x;
      const y = omt * omt * p0.y + 2 * omt * t * p1.y + t * t * p2.y;
      if (isPointInPolygon({ x, y }, polygon)) hits++;
    }
    return hits >= 4;
  }

  if ((stroke.tool === 'line' || stroke.tool === 'arrow') && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const total = 9;
    let hits = 0;
    for (let i = 0; i < total; i++) {
      const t = i / (total - 1);
      if (
        isPointInPolygon(
          {
            x: start.x + (end.x - start.x) * t,
            y: start.y + (end.y - start.y) * t,
          },
          polygon
        )
      ) {
        hits++;
      }
    }
    return hits >= 3;
  }

  // Pen & Highlighter: select when a meaningful portion of points is inside the loop
  if (pts.length <= 3) {
    return pts.some((p) => isPointInPolygon(p, polygon));
  }

  const stride = pts.length > 80 ? Math.ceil(pts.length / 80) : 1;
  let sampled = 0;
  let insideCount = 0;
  for (let i = 0; i < pts.length; i += stride) {
    sampled++;
    if (isPointInPolygon(pts[i], polygon)) {
      insideCount++;
    }
  }
  return insideCount / Math.max(1, sampled) >= 0.35;
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const cross = (ux: number, uy: number, vx: number, vy: number) => ux * vy - uy * vx;
  const abx = bx - ax;
  const aby = by - ay;
  const cdx = dx - cx;
  const cdy = dy - cy;
  const d1 = cross(abx, aby, cx - ax, cy - ay);
  const d2 = cross(abx, aby, dx - ax, dy - ay);
  const d3 = cross(cdx, cdy, ax - cx, ay - cy);
  const d4 = cross(cdx, cdy, bx - cx, by - cy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

function segmentIntersectsBox(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  box: LassoBounds
): boolean {
  const x1 = box.x;
  const y1 = box.y;
  const x2 = box.x + box.width;
  const y2 = box.y + box.height;
  if (Math.max(ax, bx) < x1 || Math.min(ax, bx) > x2 || Math.max(ay, by) < y1 || Math.min(ay, by) > y2) {
    return false;
  }
  return (
    segmentsIntersect(ax, ay, bx, by, x1, y1, x2, y1) ||
    segmentsIntersect(ax, ay, bx, by, x2, y1, x2, y2) ||
    segmentsIntersect(ax, ay, bx, by, x2, y2, x1, y2) ||
    segmentsIntersect(ax, ay, bx, by, x1, y2, x1, y1)
  );
}

function isBoxSelectedByLasso(
  box: LassoBounds,
  polygon: readonly LassoPoint[],
  polyBounds: LassoBounds,
  mode: 'text' | 'image' = 'text'
): boolean {
  if (!boundsOverlap(box, polyBounds)) return false;

  const x1 = box.x;
  const y1 = box.y;
  const x2 = box.x + box.width;
  const y2 = box.y + box.height;
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;

  if (isPointInPolygon({ x: cx, y: cy }, polygon)) return true;

  // 3×3 sample grid inside the box (corners, edge midpoints & center)
  const samples: LassoPoint[] = [
    { x: x1, y: y1 },
    { x: cx, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: cy },
    { x: x2, y: y2 },
    { x: cx, y: y2 },
    { x: x1, y: y2 },
    { x: x1, y: cy },
  ];
  let sampleHits = 0;
  for (const s of samples) {
    if (isPointInPolygon(s, polygon)) sampleHits++;
  }
  if (mode === 'text' && sampleHits >= 1) return true;
  if (mode === 'image' && sampleHits >= 2) return true;

  // Check if a corner of an image is clearly encircled
  if (mode === 'image') {
    const cornerHits =
      (isPointInPolygon(samples[0], polygon) ? 1 : 0) +
      (isPointInPolygon(samples[2], polygon) ? 1 : 0) +
      (isPointInPolygon(samples[4], polygon) ? 1 : 0) +
      (isPointInPolygon(samples[6], polygon) ? 1 : 0);
    if (cornerHits >= 1) return true;
  }

  // Check how many lasso polygon vertices lie inside the box (handles loops drawn inside or across large texts/images)
  let polyInsideCount = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i];
    if (p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2) {
      polyInsideCount++;
    }
  }
  if (mode === 'text' && polyInsideCount >= 1) return true;
  if (mode === 'image' && polyInsideCount / Math.max(1, polygon.length) >= 0.2) return true;

  // Check if any lasso segment slices across the box (handles circling across wide text lines or large images)
  let edgeCrossings = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    if (segmentIntersectsBox(polygon[j].x, polygon[j].y, polygon[i].x, polygon[i].y, box)) {
      edgeCrossings++;
      if (mode === 'text' || edgeCrossings >= 2) return true;
    }
  }

  return false;
}

export function selectPageItemsInLasso(
  page: CanvasPage,
  polygon: readonly LassoPoint[],
  ctx: CanvasRenderingContext2D | null,
  layers: LassoLayerFilter = DEFAULT_LASSO_LAYERS
): LassoSelection | null {
  if (polygon.length < 3) return null;
  const polyBounds = getPolygonBounds(polygon);
  if (!polyBounds || (polyBounds.width < 6 && polyBounds.height < 6)) {
    return null;
  }

  const strokeIds: string[] = [];
  if (layers.strokes || layers.highlighter) {
    for (const stroke of page.strokes) {
      const isHi = stroke.tool === 'highlighter';
      if (isHi && !layers.highlighter) continue;
      if (!isHi && !layers.strokes) continue;
      if (isStrokeSelectedByLasso(stroke, polygon, polyBounds)) {
        strokeIds.push(stroke.id);
      }
    }
  }

  const textIds: string[] = [];
  if (layers.texts) {
    for (const item of page.texts) {
      if (!item.text) continue;
      const box = getTextItemBounds(item, ctx);
      if (isBoxSelectedByLasso(box, polygon, polyBounds, 'text')) {
        textIds.push(item.id);
      }
    }
  }

  const imageIds: string[] = [];
  if (layers.images) {
    for (const img of page.images) {
      const box: LassoBounds = {
        x: img.x,
        y: img.y,
        width: img.width,
        height: img.height,
      };
      if (isBoxSelectedByLasso(box, polygon, polyBounds, 'image')) {
        imageIds.push(img.id);
      }
    }
  }

  const backgroundSnippet = layers.background
    ? createBackgroundSnippetFromBounds(page, polyBounds)
    : null;

  if (
    strokeIds.length === 0 &&
    textIds.length === 0 &&
    imageIds.length === 0 &&
    !backgroundSnippet
  ) {
    return null;
  }

  return {
    pageId: page.id,
    strokeIds,
    textIds,
    imageIds,
    ...(backgroundSnippet ? { backgroundSnippet } : {}),
  };
}

/** Crops a rectangular snippet from the page's locked PDF/image background matching the given bounds */
export function createBackgroundSnippetFromBounds(
  page: CanvasPage,
  bounds: LassoBounds
): LassoBackgroundSnippet | null {
  const cropped = cropBackgroundImageRect(page, bounds);
  if (!cropped) return null;
  return {
    bounds: {
      x: cropped.x,
      y: cropped.y,
      width: cropped.width,
      height: cropped.height,
    },
    src: cropped.src,
    naturalWidth: cropped.naturalWidth,
    naturalHeight: cropped.naturalHeight,
    name: cropped.name,
    opacity: cropped.opacity,
  };
}

/** Crops a background snippet from a freehand lasso polygon (when page has a PDF/image background) */
export function selectBackgroundSnippetInLasso(
  page: CanvasPage,
  polygon: readonly LassoPoint[]
): LassoSelection | null {
  if (polygon.length < 3 || !page.backgroundImage?.src) return null;
  const polyBounds = getPolygonBounds(polygon);
  if (!polyBounds || polyBounds.width < 14 || polyBounds.height < 14) return null;
  const snippet = createBackgroundSnippetFromBounds(page, polyBounds);
  if (!snippet) return null;
  return {
    pageId: page.id,
    strokeIds: [],
    textIds: [],
    imageIds: [],
    backgroundSnippet: snippet,
  };
}

/**
 * Extracts text spans from a text-based PDF background inside the user's lasso loop,
 * sorted into natural reading order with exact font size, column width & line layout.
 */
export function selectPdfTextInLasso(
  page: CanvasPage,
  polygon: readonly LassoPoint[]
): PdfLassoSelection | null {
  const spans = page.backgroundImage?.textLayer;
  if (!spans || spans.length === 0 || polygon.length < 3) return null;
  const polyBounds = getPolygonBounds(polygon);
  if (!polyBounds || (polyBounds.width < 6 && polyBounds.height < 6)) {
    return null;
  }

  const matched: PdfTextSpan[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const span of spans) {
    if (!span.str) continue;
    const box: LassoBounds = {
      x: span.x,
      y: span.y,
      width: Math.max(2, span.width),
      height: Math.max(4, span.height),
    };
    if (!boundsOverlap(box, polyBounds)) continue;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const inside =
      isPointInPolygon({ x: cx, y: cy }, polygon) ||
      isPointInPolygon({ x: box.x + box.width * 0.25, y: cy }, polygon) ||
      isPointInPolygon({ x: box.x + box.width * 0.75, y: cy }, polygon);
    if (!inside) continue;

    matched.push(span);
    if (box.x < minX) minX = box.x;
    if (box.y < minY) minY = box.y;
    if (box.x + box.width > maxX) maxX = box.x + box.width;
    if (box.y + box.height > maxY) maxY = box.y + box.height;
  }

  if (matched.length === 0) return null;

  // Group into reading lines by Y center, then sort each line left-to-right
  const sorted = [...matched].sort((a, b) => {
    const tol = Math.max(a.fontSize, b.fontSize) * 0.55;
    if (Math.abs(a.y - b.y) <= tol) {
      return a.x - b.x;
    }
    return a.y - b.y;
  });

  const lines: PdfTextSpan[][] = [];
  for (const span of sorted) {
    const lastLine = lines[lines.length - 1];
    if (!lastLine) {
      lines.push([span]);
      continue;
    }
    const ref = lastLine[0];
    const tol = Math.max(ref.fontSize, span.fontSize) * 0.55;
    if (Math.abs(span.y - ref.y) <= tol) {
      lastLine.push(span);
    } else {
      lines.push([span]);
    }
  }

  const textLines = lines
    .map((line) => {
      line.sort((a, b) => a.x - b.x);
      let lineText = '';
      for (let i = 0; i < line.length; i++) {
        const curr = line[i];
        if (i > 0) {
          const prev = line[i - 1];
          const gap = curr.x - (prev.x + prev.width);
          const alreadySpaced = /\s$/.test(lineText) || /^\s/.test(curr.str);
          if (!alreadySpaced && gap > Math.max(prev.fontSize, curr.fontSize) * 0.16) {
            lineText += ' ';
          }
        }
        lineText += curr.str;
      }
      return lineText.trim();
    })
    .filter((l) => l.length > 0);

  const text = textLines.join('\n').trim();
  if (!text) return null;

  // Compute character-weighted median font size so copied/moved text matches exact PDF size
  const weightedSizes: { size: number; weight: number }[] = [];
  let totalWeight = 0;
  for (const s of matched) {
    const w = Math.max(1, s.str.trim().length);
    if (s.fontSize > 2) {
      weightedSizes.push({ size: s.fontSize, weight: w });
      totalWeight += w;
    }
  }
  weightedSizes.sort((a, b) => a.size - b.size);
  let dominantFontSize = 18;
  if (totalWeight > 0) {
    let acc = 0;
    for (const entry of weightedSizes) {
      acc += entry.weight;
      if (acc >= totalWeight / 2) {
        dominantFontSize = entry.size;
        break;
      }
    }
  }
  const clampedFontSize = Math.max(10, Math.min(96, Math.round(dominantFontSize * 10) / 10));
  const rawW = Math.max(24, maxX - minX);
  const rawH = Math.max(18, maxY - minY);
  const pad = 4;

  return {
    pageId: page.id,
    spans: matched,
    text,
    bounds: {
      x: minX - pad,
      y: minY - pad,
      width: rawW + pad * 2,
      height: rawH + pad * 2,
    },
    fontSize: clampedFontSize,
    maxWidth: Math.max(60, Math.round(rawW + 10)),
    rawPolyBounds: polyBounds,
  };
}

/** Converts a captured PDF text lasso selection into a faithfully formatted CanvasTextItem */
export function pdfLassoSelectionToCanvasText(
  pdfSel: PdfLassoSelection,
  options?: {
    id?: string;
    color?: string;
    fontFamily?: CanvasFontFamily;
    bold?: boolean;
  }
): CanvasTextItem {
  return {
    id: options?.id ?? generateId(),
    x: Math.round((pdfSel.bounds.x + 4) * 10) / 10,
    y: Math.round((pdfSel.bounds.y + 4) * 10) / 10,
    text: pdfSel.text,
    color: options?.color ?? 'auto',
    fontSize: pdfSel.fontSize,
    fontFamily: options?.fontFamily ?? 'sans',
    bold: options?.bold ?? false,
    maxWidth: pdfSel.maxWidth,
  };
}

/** Builds a LassoClipboardData entry from a captured PDF text block (preserving form, size & width) */
export function extractPdfLassoClipboard(
  pdfSel: PdfLassoSelection,
  options?: { color?: string; fontFamily?: CanvasFontFamily; bold?: boolean }
): LassoClipboardData {
  const item = pdfLassoSelectionToCanvasText(pdfSel, options);
  return {
    strokes: [],
    texts: [item],
    images: [],
    bounds: { ...pdfSel.bounds },
    sourcePageId: pdfSel.pageId,
  };
}

/** Extracts plain text from any CanvasTextItems inside a LassoSelection (in top-to-bottom order) */
export function extractSelectedPlainText(
  page: CanvasPage,
  selection: LassoSelection
): string {
  if (selection.textIds.length === 0) return '';
  const textSet = new Set(selection.textIds);
  const items = page.texts
    .filter((t) => textSet.has(t.id) && t.text.trim().length > 0)
    .sort((a, b) => (Math.abs(a.y - b.y) < 12 ? a.x - b.x : a.y - b.y));
  return items.map((t) => t.text.trim()).join('\n\n');
}

/** Tap-to-select a single topmost object when the user taps without drawing a loop */
export function selectPageItemAtPoint(
  page: CanvasPage,
  pt: LassoPoint,
  ctx: CanvasRenderingContext2D | null,
  tolerance = 10,
  layers: LassoLayerFilter = DEFAULT_LASSO_LAYERS
): LassoSelection | null {
  if (layers.texts) {
    const textPad = Math.max(tolerance, 12);
    for (let i = page.texts.length - 1; i >= 0; i--) {
      const item = page.texts[i];
      if (!item.text) continue;
      if (ctx) {
        if (isPointHittingText(ctx, pt, item, textPad)) {
          return {
            pageId: page.id,
            strokeIds: [],
            textIds: [item.id],
            imageIds: [],
          };
        }
      } else {
        const box = getTextItemBounds(item, null);
        if (
          pt.x >= box.x - textPad &&
          pt.x <= box.x + box.width + textPad &&
          pt.y >= box.y - textPad &&
          pt.y <= box.y + box.height + textPad
        ) {
          return {
            pageId: page.id,
            strokeIds: [],
            textIds: [item.id],
            imageIds: [],
          };
        }
      }
    }
  }

  if (layers.strokes || layers.highlighter) {
    for (let i = page.strokes.length - 1; i >= 0; i--) {
      const stroke = page.strokes[i];
      const isHi = stroke.tool === 'highlighter';
      if (isHi && !layers.highlighter) continue;
      if (!isHi && !layers.strokes) continue;
      if (isPointHittingStroke(pt, stroke, tolerance)) {
        return {
          pageId: page.id,
          strokeIds: [stroke.id],
          textIds: [],
          imageIds: [],
        };
      }
    }
  }

  if (layers.images) {
    const imgPad = 4;
    for (let i = page.images.length - 1; i >= 0; i--) {
      const img = page.images[i];
      if (
        isPointHittingImage(pt, img) ||
        (pt.x >= img.x - imgPad &&
          pt.x <= img.x + img.width + imgPad &&
          pt.y >= img.y - imgPad &&
          pt.y <= img.y + img.height + imgPad)
      ) {
        return {
          pageId: page.id,
          strokeIds: [],
          textIds: [],
          imageIds: [img.id],
        };
      }
    }
  }

  return null;
}

function getTextItemBounds(
  item: CanvasTextItem,
  ctx: CanvasRenderingContext2D | null
): LassoBounds {
  if (ctx) {
    const b = measureCanvasTextBounds(ctx, item);
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  }
  const lines = item.text.split('\n');
  const maxLen = Math.max(4, ...lines.map((l) => l.length));
  const estW = item.maxWidth
    ? Math.min(item.maxWidth, maxLen * item.fontSize * 0.62)
    : maxLen * item.fontSize * 0.62;
  const estH = Math.max(1, lines.length) * item.fontSize * 1.35;
  return { x: item.x, y: item.y, width: estW, height: estH };
}

export function computeLassoSelectionBounds(
  page: CanvasPage,
  selection: LassoSelection,
  ctx: CanvasRenderingContext2D | null
): LassoBounds | null {
  const strokeSet = new Set(selection.strokeIds);
  const textSet = new Set(selection.textIds);
  const imageSet = new Set(selection.imageIds);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x1: number, y1: number, x2: number, y2: number) => {
    if (x1 < minX) minX = x1;
    if (y1 < minY) minY = y1;
    if (x2 > maxX) maxX = x2;
    if (y2 > maxY) maxY = y2;
  };

  for (const stroke of page.strokes) {
    if (!strokeSet.has(stroke.id)) continue;
    const b = getStrokeBounds(stroke);
    if (b) include(b.minX, b.minY, b.maxX, b.maxY);
  }

  for (const item of page.texts) {
    if (!textSet.has(item.id)) continue;
    const b = getTextItemBounds(item, ctx);
    include(b.x - 4, b.y - 3, b.x + b.width + 4, b.y + b.height + 3);
  }

  for (const img of page.images) {
    if (!imageSet.has(img.id)) continue;
    include(img.x, img.y, img.x + img.width, img.y + img.height);
  }

  if (selection.backgroundSnippet) {
    const b = selection.backgroundSnippet.bounds;
    include(b.x, b.y, b.x + b.width, b.y + b.height);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;

  const pad = 6;
  const width = Math.max(24, maxX - minX + pad * 2);
  const height = Math.max(24, maxY - minY + pad * 2);
  return {
    x: minX - pad,
    y: minY - pad,
    width,
    height,
  };
}

function getEffectiveScaleX(t: LassoTransform): number {
  return t.scaleX !== undefined ? t.scaleX : t.scale;
}

export function isWidthOnlyTransform(t: LassoTransform): boolean {
  return t.scaleX !== undefined && Math.abs(t.scale - 1) < 0.0005 && Math.abs(t.scaleX - 1) > 0.0005;
}

export function transformPoint(
  x: number,
  y: number,
  t: LassoTransform
): { x: number; y: number } {
  const sx = getEffectiveScaleX(t);
  return {
    x: t.anchorX + (x - t.anchorX) * sx + t.dx,
    y: t.anchorY + (y - t.anchorY) * t.scale + t.dy,
  };
}

export function transformBounds(
  bounds: LassoBounds,
  t: LassoTransform
): LassoBounds {
  const sx = getEffectiveScaleX(t);
  const tl = transformPoint(bounds.x, bounds.y, t);
  return {
    x: tl.x,
    y: tl.y,
    width: Math.max(24, bounds.width * sx),
    height: Math.max(16, bounds.height * t.scale),
  };
}

/** Transforms a single CanvasTextItem cleanly (proportional fontSize on corner resize, live maxWidth reflow on side resize) */
export function transformCanvasTextItem(
  item: CanvasTextItem,
  transform: LassoTransform,
  ctx: CanvasRenderingContext2D | null
): CanvasTextItem {
  const sx = getEffectiveScaleX(transform);
  const widthOnly = isWidthOnlyTransform(transform);
  const nextPos = transformPoint(item.x, item.y, transform);

  if (widthOnly) {
    const baseW = item.maxWidth ?? getTextItemBounds(item, ctx).width;
    const nextMaxWidth = Math.max(60, Math.round(baseW * sx));
    return {
      ...item,
      x: Math.round(nextPos.x * 10) / 10,
      y: Math.round(nextPos.y * 10) / 10,
      maxWidth: nextMaxWidth,
    };
  }

  const nextFontSize = Math.max(
    8,
    Math.min(180, Math.round(item.fontSize * transform.scale * 10) / 10)
  );
  const nextMaxWidth =
    item.maxWidth !== undefined
      ? Math.max(60, Math.round(item.maxWidth * sx))
      : undefined;
  return {
    ...item,
    x: Math.round(nextPos.x * 10) / 10,
    y: Math.round(nextPos.y * 10) / 10,
    fontSize: nextFontSize,
    ...(nextMaxWidth !== undefined ? { maxWidth: nextMaxWidth } : {}),
  };
}

/** Computes live transformed bounds (including dynamic vertical reflow height when resizing text width) */
export function computeDisplayedLassoBounds(
  page: CanvasPage,
  selection: LassoSelection,
  baseBounds: LassoBounds,
  transform: LassoTransform | null,
  ctx: CanvasRenderingContext2D | null
): LassoBounds {
  if (!transform) return baseBounds;
  if (
    isWidthOnlyTransform(transform) &&
    selection.textIds.length > 0 &&
    selection.strokeIds.length === 0 &&
    selection.imageIds.length === 0 &&
    !selection.backgroundSnippet
  ) {
    const textSet = new Set(selection.textIds);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const item of page.texts) {
      if (!textSet.has(item.id)) continue;
      const transformed = transformCanvasTextItem(item, transform, ctx);
      const b = getTextItemBounds(transformed, ctx);
      const boxW = transformed.maxWidth ? Math.max(b.width, transformed.maxWidth) : b.width;
      if (b.x - 4 < minX) minX = b.x - 4;
      if (b.y - 3 < minY) minY = b.y - 3;
      if (b.x + boxW + 4 > maxX) maxX = b.x + boxW + 4;
      if (b.y + b.height + 3 > maxY) maxY = b.y + b.height + 3;
    }
    if (Number.isFinite(minX) && Number.isFinite(minY)) {
      const pad = 6;
      return {
        x: minX - pad,
        y: minY - pad,
        width: Math.max(36, maxX - minX + pad * 2),
        height: Math.max(24, maxY - minY + pad * 2),
      };
    }
  }
  return transformBounds(baseBounds, transform);
}

function snippetToImageItem(
  snippet: LassoBackgroundSnippet,
  id: string,
  transform?: LassoTransform
): CanvasImageItem {
  if (!transform) {
    return {
      id,
      src: snippet.src,
      name: snippet.name,
      x: Math.round(snippet.bounds.x),
      y: Math.round(snippet.bounds.y),
      width: Math.max(24, Math.round(snippet.bounds.width)),
      height: Math.max(24, Math.round(snippet.bounds.height)),
      naturalWidth: snippet.naturalWidth,
      naturalHeight: snippet.naturalHeight,
      opacity: snippet.opacity,
    };
  }
  const sx = getEffectiveScaleX(transform);
  const nextPos = transformPoint(snippet.bounds.x, snippet.bounds.y, transform);
  return {
    id,
    src: snippet.src,
    name: snippet.name,
    x: Math.round(nextPos.x),
    y: Math.round(nextPos.y),
    width: Math.max(24, Math.round(snippet.bounds.width * sx)),
    height: Math.max(24, Math.round(snippet.bounds.height * transform.scale)),
    naturalWidth: snippet.naturalWidth,
    naturalHeight: snippet.naturalHeight,
    opacity: snippet.opacity,
  };
}

export function applyTransformToPageSnapshot(
  page: CanvasPage,
  selection: LassoSelection,
  transform: LassoTransform,
  ctx: CanvasRenderingContext2D | null = null
): { snapshot: CanvasSnapshot; nextSelection: LassoSelection } {
  const strokeSet = new Set(selection.strokeIds);
  const textSet = new Set(selection.textIds);
  const imageSet = new Set(selection.imageIds);
  const sx = getEffectiveScaleX(transform);

  const strokes: Stroke[] = page.strokes.map((s) => {
    if (!strokeSet.has(s.id)) return s;
    const widthScale = isWidthOnlyTransform(transform) ? 1 : transform.scale;
    const nextWidth = Math.max(0.8, Math.min(120, Math.round(s.width * widthScale * 100) / 100));
    return {
      ...s,
      width: nextWidth,
      points: s.points.map((pt) => {
        const next = transformPoint(pt.x, pt.y, transform);
        return {
          x: Math.round(next.x * 10) / 10,
          y: Math.round(next.y * 10) / 10,
          pressure: pt.pressure,
          ...(pt.t !== undefined ? { t: pt.t } : {}),
        };
      }),
    };
  });

  const texts: CanvasTextItem[] = page.texts.map((item) => {
    if (!textSet.has(item.id)) return item;
    return transformCanvasTextItem(item, transform, ctx);
  });

  const images: CanvasImageItem[] = page.images.map((img) => {
    if (!imageSet.has(img.id)) return img;
    const nextPos = transformPoint(img.x, img.y, transform);
    return {
      ...img,
      x: Math.round(nextPos.x),
      y: Math.round(nextPos.y),
      width: Math.max(24, Math.round(img.width * sx)),
      height: Math.max(24, Math.round(img.height * transform.scale)),
    };
  });

  let nextImageIds = selection.imageIds;
  if (selection.backgroundSnippet) {
    const liftedId = generateId();
    const liftedImg = snippetToImageItem(selection.backgroundSnippet, liftedId, transform);
    images.push(liftedImg);
    nextImageIds = [...selection.imageIds, liftedId];
  }

  return {
    snapshot: { strokes, texts, images },
    nextSelection: {
      pageId: selection.pageId,
      strokeIds: selection.strokeIds,
      textIds: selection.textIds,
      imageIds: nextImageIds,
    },
  };
}

export function updateLassoTextsStyle(
  page: CanvasPage,
  selection: LassoSelection,
  patch: {
    fontSizeDelta?: number;
    fontSize?: number;
    fontFamily?: CanvasFontFamily;
    bold?: boolean;
    clearMaxWidth?: boolean;
  }
): CanvasSnapshot {
  const textSet = new Set(selection.textIds);
  return {
    strokes: page.strokes,
    texts: page.texts.map((t) => {
      if (!textSet.has(t.id)) return t;
      const nextFontSize =
        patch.fontSize !== undefined
          ? Math.max(10, Math.min(140, Math.round(patch.fontSize)))
          : patch.fontSizeDelta !== undefined
            ? Math.max(10, Math.min(140, Math.round(t.fontSize + patch.fontSizeDelta)))
            : t.fontSize;
      const next: CanvasTextItem = {
        ...t,
        fontSize: nextFontSize,
        fontFamily: patch.fontFamily ?? t.fontFamily,
        bold: patch.bold !== undefined ? patch.bold : t.bold,
      };
      if (patch.clearMaxWidth) {
        delete next.maxWidth;
      }
      return next;
    }),
    images: page.images,
  };
}

export function recolorLassoSelection(
  page: CanvasPage,
  selection: LassoSelection,
  color: string
): CanvasSnapshot {
  const strokeSet = new Set(selection.strokeIds);
  const textSet = new Set(selection.textIds);

  return {
    strokes: page.strokes.map((s) =>
      strokeSet.has(s.id) ? { ...s, color } : s
    ),
    texts: page.texts.map((t) =>
      textSet.has(t.id) ? { ...t, color } : t
    ),
    images: page.images,
  };
}

export function deleteLassoSelection(
  page: CanvasPage,
  selection: LassoSelection
): CanvasSnapshot {
  const strokeSet = new Set(selection.strokeIds);
  const textSet = new Set(selection.textIds);
  const imageSet = new Set(selection.imageIds);

  return {
    strokes: page.strokes.filter((s) => !strokeSet.has(s.id)),
    texts: page.texts.filter((t) => !textSet.has(t.id)),
    images: page.images.filter((img) => !imageSet.has(img.id)),
  };
}

export function duplicateLassoSelection(
  page: CanvasPage,
  selection: LassoSelection,
  offset: { dx: number; dy: number } = { dx: 24, dy: 24 }
): { snapshot: CanvasSnapshot; nextSelection: LassoSelection } {
  const strokeSet = new Set(selection.strokeIds);
  const textSet = new Set(selection.textIds);
  const imageSet = new Set(selection.imageIds);

  const newStrokes: Stroke[] = [];
  const newStrokeIds: string[] = [];
  for (const s of page.strokes) {
    if (!strokeSet.has(s.id)) continue;
    const id = generateId();
    newStrokeIds.push(id);
    newStrokes.push({
      ...s,
      id,
      points: s.points.map((pt) => ({
        x: pt.x + offset.dx,
        y: pt.y + offset.dy,
        pressure: pt.pressure,
        ...(pt.t !== undefined ? { t: pt.t } : {}),
      })),
    });
  }

  const newTexts: CanvasTextItem[] = [];
  const newTextIds: string[] = [];
  for (const t of page.texts) {
    if (!textSet.has(t.id)) continue;
    const id = generateId();
    newTextIds.push(id);
    newTexts.push({
      ...t,
      id,
      x: t.x + offset.dx,
      y: t.y + offset.dy,
    });
  }

  const newImages: CanvasImageItem[] = [];
  const newImageIds: string[] = [];
  if (selection.backgroundSnippet) {
    const id = generateId();
    newImageIds.push(id);
    const base = snippetToImageItem(selection.backgroundSnippet, id);
    newImages.push({
      ...base,
      x: Math.round(base.x + offset.dx),
      y: Math.round(base.y + offset.dy),
    });
  }
  for (const img of page.images) {
    if (!imageSet.has(img.id)) continue;
    const id = generateId();
    newImageIds.push(id);
    newImages.push({
      ...img,
      id,
      x: Math.round(img.x + offset.dx),
      y: Math.round(img.y + offset.dy),
    });
  }

  return {
    snapshot: {
      strokes: [...page.strokes, ...newStrokes],
      texts: [...page.texts, ...newTexts],
      images: [...page.images, ...newImages],
    },
    nextSelection: {
      pageId: page.id,
      strokeIds: newStrokeIds,
      textIds: newTextIds,
      imageIds: newImageIds,
    },
  };
}

export function extractLassoClipboard(
  page: CanvasPage,
  selection: LassoSelection,
  ctx: CanvasRenderingContext2D | null
): LassoClipboardData | null {
  const bounds = computeLassoSelectionBounds(page, selection, ctx);
  if (!bounds) return null;

  const strokeSet = new Set(selection.strokeIds);
  const textSet = new Set(selection.textIds);
  const imageSet = new Set(selection.imageIds);

  const copiedImages: CanvasImageItem[] = [];
  if (selection.backgroundSnippet) {
    copiedImages.push(snippetToImageItem(selection.backgroundSnippet, generateId()));
  }
  for (const img of page.images) {
    if (imageSet.has(img.id)) {
      copiedImages.push({ ...img });
    }
  }

  return {
    strokes: page.strokes
      .filter((s) => strokeSet.has(s.id))
      .map((s) => ({
        ...s,
        points: s.points.map((pt) => ({ ...pt })),
      })),
    texts: page.texts
      .filter((t) => textSet.has(t.id))
      .map((t) => ({ ...t })),
    images: copiedImages,
    bounds,
    sourcePageId: page.id,
  };
}

export function pasteLassoClipboard(
  page: CanvasPage,
  clipboard: LassoClipboardData,
  targetCenter?: { x: number; y: number }
): { snapshot: CanvasSnapshot; nextSelection: LassoSelection } {
  const srcCenterX = clipboard.bounds.x + clipboard.bounds.width / 2;
  const srcCenterY = clipboard.bounds.y + clipboard.bounds.height / 2;

  let dx = 28;
  let dy = 28;
  if (targetCenter) {
    dx = targetCenter.x - srcCenterX;
    dy = targetCenter.y - srcCenterY;
  } else if (clipboard.sourcePageId !== page.id) {
    // Center nicely on a different page
    dx = page.width / 2 - srcCenterX;
    dy = Math.min(page.height / 2, 360) - srcCenterY;
  }

  const newStrokes: Stroke[] = [];
  const newStrokeIds: string[] = [];
  for (const s of clipboard.strokes) {
    const id = generateId();
    newStrokeIds.push(id);
    newStrokes.push({
      ...s,
      id,
      points: s.points.map((pt) => ({
        x: pt.x + dx,
        y: pt.y + dy,
        pressure: pt.pressure,
        ...(pt.t !== undefined ? { t: pt.t } : {}),
      })),
    });
  }

  const newTexts: CanvasTextItem[] = [];
  const newTextIds: string[] = [];
  for (const t of clipboard.texts) {
    const id = generateId();
    newTextIds.push(id);
    newTexts.push({
      ...t,
      id,
      x: t.x + dx,
      y: t.y + dy,
    });
  }

  const newImages: CanvasImageItem[] = [];
  const newImageIds: string[] = [];
  for (const img of clipboard.images) {
    const id = generateId();
    newImageIds.push(id);
    newImages.push({
      ...img,
      id,
      x: Math.round(img.x + dx),
      y: Math.round(img.y + dy),
    });
  }

  return {
    snapshot: {
      strokes: [...page.strokes, ...newStrokes],
      texts: [...page.texts, ...newTexts],
      images: [...page.images, ...newImages],
    },
    nextSelection: {
      pageId: page.id,
      strokeIds: newStrokeIds,
      textIds: newTextIds,
      imageIds: newImageIds,
    },
  };
}

/** Draws the active freehand lasso loop on the live canvas overlay */
export function drawLassoPath(
  ctx: CanvasRenderingContext2D,
  points: readonly LassoPoint[],
  invZoom = 1,
  darkPaper = false
) {
  if (points.length < 2) return;

  const strokeColor = darkPaper ? '#818cf8' : '#4f46e5';
  const fillColor = darkPaper
    ? 'rgba(129, 140, 248, 0.14)'
    : 'rgba(79, 70, 229, 0.09)';

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.closePath();

  // Subtle translucent fill inside loop
  ctx.fillStyle = fillColor;
  ctx.fill();

  // Main dashed lasso stroke along user's path
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = Math.max(1.2, 2 * invZoom);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([7 * invZoom, 5 * invZoom]);
  ctx.stroke();

  // Faint closing guide line back to start
  if (points.length >= 3) {
    const last = points[points.length - 1];
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(points[0].x, points[0].y);
    ctx.strokeStyle = darkPaper
      ? 'rgba(129, 140, 248, 0.45)'
      : 'rgba(79, 70, 229, 0.35)';
    ctx.lineWidth = Math.max(0.9, 1.3 * invZoom);
    ctx.setLineDash([4 * invZoom, 4 * invZoom]);
    ctx.stroke();
  }

  // Start anchor dot
  ctx.setLineDash([]);
  ctx.fillStyle = strokeColor;
  ctx.beginPath();
  ctx.arc(points[0].x, points[0].y, Math.max(2.2, 3.2 * invZoom), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** Draws only the currently selected items transformed on the 120Hz live canvas during move/resize */
export function renderSelectedItemsPreview(
  ctx: CanvasRenderingContext2D,
  page: CanvasPage,
  selection: LassoSelection,
  transform: LassoTransform,
  theme: ThemeMode
) {
  const strokeSet = new Set(selection.strokeIds);
  const textSet = new Set(selection.textIds);
  const imageSet = new Set(selection.imageIds);
  const sx = getEffectiveScaleX(transform);
  const widthOnly = isWidthOnlyTransform(transform);

  // 1. Background snippet + Selected images + strokes (canvas transform)
  const hasNonText =
    Boolean(selection.backgroundSnippet) ||
    selection.imageIds.length > 0 ||
    selection.strokeIds.length > 0;

  if (hasNonText) {
    ctx.save();
    ctx.translate(transform.anchorX + transform.dx, transform.anchorY + transform.dy);
    ctx.scale(sx, transform.scale);
    ctx.translate(-transform.anchorX, -transform.anchorY);

    if (selection.backgroundSnippet) {
      drawCanvasImage(ctx, snippetToImageItem(selection.backgroundSnippet, 'bg-preview'));
    }

    for (const img of page.images) {
      if (!imageSet.has(img.id)) continue;
      drawCanvasImage(ctx, img);
    }

    for (const stroke of page.strokes) {
      if (stroke.tool === 'highlighter' && strokeSet.has(stroke.id)) {
        drawStroke(ctx, stroke, page.paperConfig, theme);
      }
    }

    for (const stroke of page.strokes) {
      if (stroke.tool !== 'highlighter' && strokeSet.has(stroke.id)) {
        drawStroke(ctx, stroke, page.paperConfig, theme);
      }
    }

    ctx.restore();
  }

  // 2. Selected texts (live reflowed maxWidth when width-resizing so letters never stretch!)
  if (selection.textIds.length > 0) {
    if (widthOnly) {
      for (const textItem of page.texts) {
        if (!textSet.has(textItem.id)) continue;
        const reflowed = transformCanvasTextItem(textItem, transform, ctx);
        drawCanvasText(ctx, reflowed, page.paperConfig, theme, false);
      }
    } else {
      ctx.save();
      ctx.translate(transform.anchorX + transform.dx, transform.anchorY + transform.dy);
      ctx.scale(transform.scale, transform.scale);
      ctx.translate(-transform.anchorX, -transform.anchorY);
      for (const textItem of page.texts) {
        if (!textSet.has(textItem.id)) continue;
        drawCanvasText(ctx, textItem, page.paperConfig, theme, false);
      }
      ctx.restore();
    }
  }
}

/** Draws a captured PDF text block being dragged or resized live at 120Hz (lifted as a faithful CanvasTextItem) */
export function renderPdfLassoTextPreview(
  ctx: CanvasRenderingContext2D,
  page: CanvasPage,
  baseTextItem: CanvasTextItem,
  transform: LassoTransform,
  theme: ThemeMode
) {
  const transformed = transformCanvasTextItem(baseTextItem, transform, ctx);
  drawCanvasText(ctx, transformed, page.paperConfig, theme, false);
}

import type { LaserFadePreset, LaserMode } from '../types';

export const DEFAULT_LASER_COLORS = [
  { value: '#ff2442', label: 'Laser-Rot' },
  { value: '#22c55e', label: 'Laser-Grün' },
  { value: '#3b82f6', label: 'Laser-Blau' },
  { value: '#ec4899', label: 'Laser-Pink' },
  { value: '#f97316', label: 'Laser-Orange' },
  { value: '#06b6d4', label: 'Laser-Cyan' },
] as const;

export const LASER_SIZE_PRESETS = [
  { label: 'S', value: 6 },
  { label: 'M', value: 10 },
  { label: 'L', value: 15 },
  { label: 'XL', value: 22 },
] as const;

export interface LaserFadeConfig {
  id: LaserFadePreset;
  label: string;
  holdMs: number;
  fadeMs: number;
  maxLiveAgeMs: number;
}

export const LASER_FADE_PRESETS: readonly LaserFadeConfig[] = [
  { id: 'short', label: 'Kurz', holdMs: 320, fadeMs: 650, maxLiveAgeMs: 1800 },
  { id: 'medium', label: 'Mittel', holdMs: 620, fadeMs: 1050, maxLiveAgeMs: 2800 },
  { id: 'long', label: 'Lang', holdMs: 1450, fadeMs: 1450, maxLiveAgeMs: 4600 },
];

export function getLaserFadeConfig(preset: LaserFadePreset): LaserFadeConfig {
  return (
    LASER_FADE_PRESETS.find((p) => p.id === preset) ?? LASER_FADE_PRESETS[1]
  );
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const rgbCache = new Map<string, Rgb>();

function parseHexToRgb(hex: string): Rgb {
  const key = hex.toLowerCase();
  const cached = rgbCache.get(key);
  if (cached) return cached;
  const clean = key.replace(/^#/, '');
  let r = 255;
  let g = 36;
  let b = 66;
  if (clean.length === 6) {
    const pr = Number.parseInt(clean.slice(0, 2), 16);
    const pg = Number.parseInt(clean.slice(2, 4), 16);
    const pb = Number.parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(pr) && !Number.isNaN(pg) && !Number.isNaN(pb)) {
      r = pr;
      g = pg;
      b = pb;
    }
  } else if (clean.length === 3) {
    const pr = Number.parseInt(clean[0] + clean[0], 16);
    const pg = Number.parseInt(clean[1] + clean[1], 16);
    const pb = Number.parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(pr) && !Number.isNaN(pg) && !Number.isNaN(pb)) {
      r = pr;
      g = pg;
      b = pb;
    }
  }
  const rgb = { r, g, b };
  rgbCache.set(key, rgb);
  return rgb;
}

function rgba(rgb: Rgb, a: number): string {
  const clamped = Math.max(0, Math.min(1, a));
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clamped.toFixed(3)})`;
}

interface LaserPoint {
  x: number;
  y: number;
  t: number;
}

interface LaserDotState {
  x: number;
  y: number;
  color: string;
  size: number;
  isDown: boolean;
  startedAt: number;
  releasedAt: number | null;
  comet: LaserPoint[];
}

interface LaserTrailState {
  color: string;
  size: number;
  points: LaserPoint[];
  active: boolean;
  endedAt: number | null;
  holdMs: number;
  fadeMs: number;
  maxLiveAgeMs: number;
}

interface LaserHoverState {
  x: number;
  y: number;
  color: string;
  size: number;
  mode: LaserMode;
}

const DOT_FADE_OUT_MS = 320;
const DOT_COMET_LIFETIME_MS = 135;

/**
 * Ephemeral, 120Hz-optimized Laser Pointer engine supporting both
 * 'dot' (glowing point with subtle optical persistence) and
 * 'line' (glowing laser trail with progressive tail-to-head dissolve).
 * Never mutates persistent note/canvas state.
 */
export class LaserPointerEngine {
  private activeDot: LaserDotState | null = null;
  private fadingDots: LaserDotState[] = [];
  private trails: LaserTrailState[] = [];
  private activeTrail: LaserTrailState | null = null;
  private hover: LaserHoverState | null = null;
  private activeMode: LaserMode | null = null;

  start(
    x: number,
    y: number,
    mode: LaserMode,
    color: string,
    size: number,
    fadePreset: LaserFadePreset,
    now = performance.now()
  ): void {
    this.hover = null;
    this.activeMode = mode;

    if (mode === 'dot') {
      if (this.activeDot) {
        this.activeDot.isDown = false;
        this.activeDot.releasedAt = now;
        this.fadingDots.push(this.activeDot);
      }
      this.activeDot = {
        x,
        y,
        color,
        size,
        isDown: true,
        startedAt: now,
        releasedAt: null,
        comet: [{ x, y, t: now }],
      };
      return;
    }

    const cfg = getLaserFadeConfig(fadePreset);
    const trail: LaserTrailState = {
      color,
      size,
      points: [{ x, y, t: now }],
      active: true,
      endedAt: null,
      holdMs: cfg.holdMs,
      fadeMs: cfg.fadeMs,
      maxLiveAgeMs: cfg.maxLiveAgeMs,
    };
    this.activeTrail = trail;
    this.trails.push(trail);
    // Keep concurrent trail count bounded
    if (this.trails.length > 24) {
      this.trails.splice(0, this.trails.length - 24);
    }
  }

  move(x: number, y: number, minStep = 1.4, now = performance.now()): void {
    if (this.activeMode === 'dot' && this.activeDot) {
      this.activeDot.x = x;
      this.activeDot.y = y;
      const last = this.activeDot.comet[this.activeDot.comet.length - 1];
      if (!last || Math.hypot(x - last.x, y - last.y) >= Math.max(0.8, minStep * 0.7)) {
        this.activeDot.comet.push({ x, y, t: now });
      }
      // Trim old comet points
      const cutoff = now - DOT_COMET_LIFETIME_MS;
      while (this.activeDot.comet.length > 1 && this.activeDot.comet[0].t < cutoff) {
        this.activeDot.comet.shift();
      }
      return;
    }

    if (this.activeMode === 'line' && this.activeTrail) {
      const pts = this.activeTrail.points;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(x - last.x, y - last.y) >= minStep) {
        pts.push({ x, y, t: now });
      }
      // Gently trim extremely old tail points on very long uninterrupted strokes
      const liveCutoff = now - this.activeTrail.maxLiveAgeMs;
      while (pts.length > 2 && pts[0].t < liveCutoff) {
        pts.shift();
      }
    }
  }

  end(now = performance.now()): void {
    if (this.activeDot) {
      this.activeDot.isDown = false;
      this.activeDot.releasedAt = now;
      this.fadingDots.push(this.activeDot);
      this.activeDot = null;
    }
    if (this.activeTrail) {
      this.activeTrail.active = false;
      this.activeTrail.endedAt = now;
      this.activeTrail = null;
    }
    this.activeMode = null;
  }

  abort(): void {
    this.activeDot = null;
    if (this.activeTrail) {
      const idx = this.trails.indexOf(this.activeTrail);
      if (idx >= 0) this.trails.splice(idx, 1);
      this.activeTrail = null;
    }
    this.activeMode = null;
  }

  setHover(x: number, y: number, color: string, size: number, mode: LaserMode): void {
    if (this.activeMode !== null) return;
    this.hover = { x, y, color, size, mode };
  }

  clearHover(): void {
    this.hover = null;
  }

  clear(): void {
    this.activeDot = null;
    this.fadingDots = [];
    this.trails = [];
    this.activeTrail = null;
    this.hover = null;
    this.activeMode = null;
  }

  isPointerDown(): boolean {
    return this.activeMode !== null;
  }

  hasHover(): boolean {
    return this.hover !== null;
  }

  /** True if anything (animated trail, active/fading dot, or hover preview) needs drawing */
  hasDrawable(): boolean {
    return (
      this.activeDot !== null ||
      this.fadingDots.length > 0 ||
      this.trails.length > 0 ||
      this.hover !== null
    );
  }

  /** True if a continuous animation frame loop is needed (active dot pulse, fading dot, or trails) */
  needsAnimationFrame(): boolean {
    return (
      this.activeDot !== null ||
      this.fadingDots.length > 0 ||
      this.trails.length > 0
    );
  }

  /**
   * Renders all active/fading laser dots, trails, and hover indicator in logical/world coords.
   * Returns true if another animation frame should be scheduled.
   */
  render(
    ctx: CanvasRenderingContext2D,
    viewScale: number,
    paperIsDark: boolean,
    now = performance.now()
  ): boolean {
    // Gentle zoom compensation so laser stays clearly visible when zoomed out without blowing up when zoomed in
    const safeScale = Math.max(0.45, Math.min(2.4, viewScale));
    const zoomComp = 1 / Math.pow(safeScale, 0.55);

    // 1. Prune and render trails (Line mode)
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const trail = this.trails[i];
      if (!trail.active && trail.endedAt !== null) {
        const elapsed = now - trail.endedAt;
        if (elapsed >= trail.holdMs + trail.fadeMs) {
          this.trails.splice(i, 1);
          continue;
        }
      }
      this.drawTrail(ctx, trail, zoomComp, paperIsDark, now);
    }

    // 2. Prune and render fading dots (Dot mode after release)
    for (let i = this.fadingDots.length - 1; i >= 0; i--) {
      const dot = this.fadingDots[i];
      const elapsed = now - (dot.releasedAt ?? now);
      if (elapsed >= DOT_FADE_OUT_MS) {
        this.fadingDots.splice(i, 1);
        continue;
      }
      const p = elapsed / DOT_FADE_OUT_MS;
      const alpha = (1 - p) * (1 - p);
      const shrink = 1 - p * 0.28;
      this.drawDot(ctx, dot, zoomComp * shrink, alpha, paperIsDark, now);
    }

    // 3. Render active pressed dot (Dot mode)
    if (this.activeDot) {
      // Prune stale comet tail even while holding still
      const cutoff = now - DOT_COMET_LIFETIME_MS;
      while (this.activeDot.comet.length > 1 && this.activeDot.comet[0].t < cutoff) {
        this.activeDot.comet.shift();
      }
      const pulse = 1 + 0.065 * Math.sin((now - this.activeDot.startedAt) * 0.0085);
      this.drawDot(ctx, this.activeDot, zoomComp * pulse, 1, paperIsDark, now);
    }

    // 4. Subtle hover reticle when pointer is hovering (desktop mouse / stylus hover)
    if (this.hover && this.activeMode === null) {
      this.drawHoverPreview(ctx, this.hover, zoomComp, paperIsDark);
    }

    return this.needsAnimationFrame();
  }

  private drawLaserTip(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    rgb: Rgb,
    alpha: number,
    paperIsDark: boolean
  ): void {
    if (alpha <= 0.01 || radius <= 0.2) return;

    // Outer neon bloom (radial gradient — GPU fast, zero shadowBlur WebKit stall)
    const outerR = radius * 3.1;
    const outerGrad = ctx.createRadialGradient(x, y, radius * 0.2, x, y, outerR);
    outerGrad.addColorStop(0, rgba(rgb, alpha * (paperIsDark ? 0.62 : 0.48)));
    outerGrad.addColorStop(0.38, rgba(rgb, alpha * (paperIsDark ? 0.28 : 0.22)));
    outerGrad.addColorStop(0.72, rgba(rgb, alpha * 0.07));
    outerGrad.addColorStop(1, rgba(rgb, 0));

    ctx.fillStyle = outerGrad;
    ctx.beginPath();
    ctx.arc(x, y, outerR, 0, Math.PI * 2);
    ctx.fill();

    // Intense colored ring / body
    const bodyR = radius * 1.15;
    const bodyGrad = ctx.createRadialGradient(x, y, radius * 0.12, x, y, bodyR);
    bodyGrad.addColorStop(0, `rgba(255, 255, 255, ${(alpha * 0.98).toFixed(3)})`);
    bodyGrad.addColorStop(0.45, rgba(rgb, alpha * 0.96));
    bodyGrad.addColorStop(0.88, rgba(rgb, alpha * 0.82));
    bodyGrad.addColorStop(1, rgba(rgb, 0));

    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(x, y, bodyR, 0, Math.PI * 2);
    ctx.fill();

    // White-hot pinpoint core
    ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.95).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.2, radius * 0.46), 0, Math.PI * 2);
    ctx.fill();
  }

  private drawDot(
    ctx: CanvasRenderingContext2D,
    dot: LaserDotState,
    scaleFactor: number,
    alpha: number,
    paperIsDark: boolean,
    now: number
  ): void {
    const rgb = parseHexToRgb(dot.color);
    const radius = Math.max(3.5, dot.size * 0.72 * scaleFactor);

    // Subtle short optical-persistence comet tail when moving fast
    const comet = dot.comet;
    if (comet.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < comet.length; i++) {
        const p0 = comet[i - 1];
        const p1 = comet[i];
        const age = Math.max(0, now - p1.t);
        const ageFactor = Math.max(0, 1 - age / DOT_COMET_LIFETIME_MS);
        const segRatio = i / (comet.length - 1);
        const segAlpha = alpha * ageFactor * segRatio * (paperIsDark ? 0.42 : 0.34);
        if (segAlpha <= 0.015) continue;

        ctx.strokeStyle = rgba(rgb, segAlpha);
        ctx.lineWidth = Math.max(1.5, radius * 1.35 * segRatio);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    this.drawLaserTip(ctx, dot.x, dot.y, radius, rgb, alpha, paperIsDark);
  }

  private drawTrail(
    ctx: CanvasRenderingContext2D,
    trail: LaserTrailState,
    zoomComp: number,
    paperIsDark: boolean,
    now: number
  ): void {
    const pts = trail.points;
    if (pts.length === 0) return;

    const rgb = parseHexToRgb(trail.color);
    const baseW = Math.max(2.6, trail.size * 0.62 * zoomComp);

    let fadeProgress = 0;
    if (!trail.active && trail.endedAt !== null) {
      const elapsed = now - trail.endedAt;
      if (elapsed > trail.holdMs) {
        fadeProgress = Math.min(1, (elapsed - trail.holdMs) / Math.max(1, trail.fadeMs));
      }
    }

    const overallAlpha = Math.max(0, 1 - Math.pow(fadeProgress, 1.75));
    if (overallAlpha <= 0.01) return;

    // Single tap / tiny dot in line mode
    let totalLen = 0;
    for (let i = 1; i < pts.length; i++) {
      totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }

    if (pts.length === 1 || totalLen < 2.5) {
      const last = pts[pts.length - 1];
      this.drawLaserTip(
        ctx,
        last.x,
        last.y,
        baseW * 1.1 * (1 - fadeProgress * 0.25),
        rgb,
        overallAlpha,
        paperIsDark
      );
      return;
    }

    // Progressive tail-to-head dissolve: advance visible start index smoothly as fadeProgress grows
    const tailCutRatio = fadeProgress > 0 ? Math.min(0.92, Math.pow(fadeProgress, 1.35) * 0.92) : 0;
    const startIdx = Math.min(
      pts.length - 2,
      Math.floor(tailCutRatio * (pts.length - 1))
    );
    const visiblePts = startIdx > 0 ? pts.slice(startIdx) : pts;
    if (visiblePts.length < 2) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Build smooth quadratic midpoint path helper for a slice of points
    const traceSmoothPath = (slice: LaserPoint[]) => {
      ctx.beginPath();
      ctx.moveTo(slice[0].x, slice[0].y);
      if (slice.length === 2) {
        ctx.lineTo(slice[1].x, slice[1].y);
        return;
      }
      for (let i = 1; i < slice.length - 1; i++) {
        const midX = (slice[i].x + slice[i + 1].x) * 0.5;
        const midY = (slice[i].y + slice[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(slice[i].x, slice[i].y, midX, midY);
      }
      const last = slice[slice.length - 1];
      ctx.lineTo(last.x, last.y);
    };

    // Soft feathered tail lead-in (first ~22% of visible points) when fading or aging
    const tailFeatherCount =
      fadeProgress > 0.02 || (trail.active && now - pts[0].t > trail.maxLiveAgeMs * 0.72)
        ? Math.min(visiblePts.length - 1, Math.max(2, Math.round(visiblePts.length * 0.22)))
        : 0;

    const bodyPts =
      tailFeatherCount > 0 ? visiblePts.slice(tailFeatherCount) : visiblePts;

    // Draw tapered feathered tail segments if dissolving
    if (tailFeatherCount > 0) {
      const steps = Math.min(6, tailFeatherCount);
      for (let s = 0; s < steps; s++) {
        const i0 = Math.floor((s / steps) * tailFeatherCount);
        const i1 = Math.min(
          visiblePts.length - 1,
          Math.max(i0 + 1, Math.floor(((s + 1) / steps) * tailFeatherCount))
        );
        const segSlice = visiblePts.slice(i0, i1 + 1);
        if (segSlice.length < 2) continue;
        const t = (s + 0.5) / steps; // 0 -> 1
        const segAlpha = overallAlpha * t * t;
        const segW = baseW * (0.45 + 0.55 * t);

        traceSmoothPath(segSlice);
        ctx.strokeStyle = rgba(rgb, segAlpha * (paperIsDark ? 0.24 : 0.18));
        ctx.lineWidth = segW * 2.9;
        ctx.stroke();

        ctx.strokeStyle = rgba(rgb, segAlpha * (paperIsDark ? 0.72 : 0.84));
        ctx.lineWidth = segW * 1.38;
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 255, 255, ${(segAlpha * 0.92).toFixed(3)})`;
        ctx.lineWidth = Math.max(1, segW * 0.5);
        ctx.stroke();
      }
    }

    // Draw main luminous laser beam body in 3 fast passes (outer aura -> neon beam -> white-hot core)
    if (bodyPts.length >= 2) {
      traceSmoothPath(bodyPts);
      ctx.strokeStyle = rgba(rgb, overallAlpha * (paperIsDark ? 0.24 : 0.18));
      ctx.lineWidth = baseW * 3.05;
      ctx.stroke();

      ctx.strokeStyle = rgba(rgb, overallAlpha * (paperIsDark ? 0.76 : 0.88));
      ctx.lineWidth = baseW * 1.42;
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 255, 255, ${(overallAlpha * 0.94).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.2, baseW * 0.52);
      ctx.stroke();
    }

    ctx.restore();

    // Live glowing laser tip dot while actively pointing/drawing (or gentle fading tip right after)
    if (trail.active || fadeProgress < 0.35) {
      const tip = visiblePts[visiblePts.length - 1];
      const tipAlpha = trail.active
        ? 1
        : overallAlpha * Math.max(0, 1 - fadeProgress / 0.35);
      this.drawLaserTip(ctx, tip.x, tip.y, baseW * 0.95, rgb, tipAlpha, paperIsDark);
    }
  }

  private drawHoverPreview(
    ctx: CanvasRenderingContext2D,
    hover: LaserHoverState,
    zoomComp: number,
    paperIsDark: boolean
  ): void {
    const rgb = parseHexToRgb(hover.color);
    const radius = Math.max(3.5, hover.size * 0.58 * zoomComp);

    ctx.save();
    // Soft translucent ring
    ctx.beginPath();
    ctx.arc(hover.x, hover.y, radius * 1.3, 0, Math.PI * 2);
    ctx.fillStyle = rgba(rgb, paperIsDark ? 0.16 : 0.12);
    ctx.fill();
    ctx.strokeStyle = rgba(rgb, 0.72);
    ctx.lineWidth = Math.max(1.2, 1.4 * zoomComp);
    if (hover.mode === 'line') {
      ctx.setLineDash([3 * zoomComp, 2.5 * zoomComp]);
    }
    ctx.stroke();

    // Tiny center dot
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(hover.x, hover.y, Math.max(1.6, radius * 0.35), 0, Math.PI * 2);
    ctx.fillStyle = rgba(rgb, 0.9);
    ctx.fill();
    ctx.restore();
  }
}

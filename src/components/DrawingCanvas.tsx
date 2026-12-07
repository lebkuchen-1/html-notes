import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  Index,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import type { NotesStore } from '../store/notesStore';
import {
  DEFAULT_PAPER_CONFIG,
  MAX_PAGE_HEIGHT,
  MAX_PAGE_WIDTH,
  MIN_PAGE_DIMENSION,
  PAGE_SIZE_PRESETS,
  type CanvasFontFamily,
  type CanvasImageItem,
  type CanvasOcclusionItem,
  type CanvasTextItem,
  type DrawingTool,
  type LaserFadePreset,
  type LaserMode,
  type PaperPattern,
  type PenStyle,
} from '../types';
import {
  isPaperDark,
  resolvePaperBackgroundColor,
} from '../utils/canvasRenderer';
import type {
  InfiniteExportScope,
  InfiniteViewportSnapshot,
  WorldRect,
} from '../utils/infiniteExport';
import {
  BRUSH_DYNAMICS_PRESETS,
  createPenPreviewStroke,
  DEFAULT_BRUSH_DYNAMICS,
  DEFAULT_FOUNTAIN_FLATNESS,
  DEFAULT_FOUNTAIN_NIB_ANGLE,
  drawStyledPenStroke,
  FOUNTAIN_ANGLE_PRESETS,
  PEN_STYLE_CONFIGS,
  PEN_STYLE_ORDER,
} from '../utils/penEngine';
import {
  extractImageFilesFromTransfer,
  processImageFile,
} from '../utils/imageImport';
import {
  countActiveLassoLayers,
  createBackgroundSnippetFromBounds,
  DEFAULT_LASSO_LAYERS,
  deleteLassoSelection,
  duplicateLassoSelection,
  extractLassoClipboard,
  extractPdfLassoClipboard,
  extractSelectedPlainText,
  formatLassoCountLabel,
  getLassoClipboard,
  getLassoItemCount,
  isLassoLayerFilterCustom,
  pasteLassoClipboard,
  pdfLassoSelectionToCanvasText,
  recolorLassoSelection,
  setLassoClipboard,
  updateLassoTextsStyle,
  type LassoLayerFilter,
  type LassoSelection,
  type PdfLassoSelection,
} from '../utils/lasso';
import { copyPlainTextToClipboard } from './PdfTextLayer';
import {
  extractPdfFilesFromTransfer,
  importFilesAsPages,
} from '../utils/pageImport';
import { generateId, PAPER_PRESETS } from '../utils/storage';
import {
  createScrollAxisState,
  filterScrollDelta,
  getOneFingerPanThreshold,
  getPalmProfile,
  isHardPalmGrowTouch,
  isHardPalmTouch,
  stabilizeReleaseVelocity,
  type ScrollAxisState,
} from '../utils/touchScroll';
import {
  CanvasPageSheet,
  getLastGlobalPenTimestamp,
  isAnyPenStrokeActive,
  markGlobalPenActivity,
  type EditingTextState,
  type SelectedImageState,
  type SelectedOcclusionState,
} from './CanvasPageSheet';
import type {
  OcclusionDisplayMode,
  OcclusionGrade,
  OcclusionPairDirection,
  OcclusionStudyCompareMode,
} from './CanvasOcclusionOverlay';
import {
  InfiniteCanvasView,
  type InfiniteCanvasHandle,
} from './InfiniteCanvasView';
import { CanvasRulerOverlay } from './CanvasRulerOverlay';
import { ColorPickerPopover } from './ColorPickerPopover';
import { CanvasExportDialog } from './CanvasExportDialog';
import type { CanvasQuickBridge } from '../utils/canvasBridge';
import {
  clampRulerCenter,
  computeRulerGeometry,
  formatRulerLengthCm,
  trySnapToRulerEdge,
  type RulerDrawAdapter,
  type RulerSide,
  type RulerState,
} from '../utils/ruler';
import {
  DEFAULT_LASER_COLORS,
  LASER_FADE_PRESETS,
  LASER_SIZE_PRESETS,
} from '../utils/laserPointer';
import {
  IconArrow,
  IconAutoShape,
  IconBallpointPen,
  IconBidirectional,
  IconBrushPen,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconClipboardPaste,
  IconEllipse,
  IconEraser,
  IconEye,
  IconEyeOff,
  IconFileUp,
  IconFitWidth,
  IconFountainPen,
  IconHighlighter,
  IconImage,
  IconLaserDot,
  IconLaserLine,
  IconLasso,
  IconLine,
  IconMaximize,
  IconOcclusion,
  IconPen,
  IconPlay,
  IconPlus,
  IconPointer,
  IconRect,
  IconRotateCcw,
  IconRuler,
  IconScribble,
  IconSwap,
  IconText,
  IconTrash,
  IconTriangle,
  IconUndo,
  IconX,
  IconZoomIn,
  IconZoomOut,
} from './Icons';
import { PageOverview } from './PageOverview';

interface DrawingCanvasProps {
  store: NotesStore;
  canvasBridge: CanvasQuickBridge;
}

const DEFAULT_PEN_COLORS = [
  { value: 'auto', label: 'Tinte (Auto)' },
  { value: '#4f46e5', label: 'Indigo' },
  { value: '#2563eb', label: 'Blau' },
  { value: '#dc2626', label: 'Rot' },
  { value: '#059669', label: 'Smaragd' },
  { value: '#ea580c', label: 'Orange' },
  { value: '#9333ea', label: 'Violett' },
] as const;

const DEFAULT_HIGHLIGHTER_COLORS = [
  { value: '#fde047', label: 'Gelb' },
  { value: '#86efac', label: 'Grün' },
  { value: '#7dd3fc', label: 'Hellblau' },
  { value: '#f9a8d4', label: 'Pink' },
  { value: '#fdba74', label: 'Pfirsich' },
] as const;

const COLOR_LABEL_MAP = new Map<string, string>(
  [
    ...DEFAULT_PEN_COLORS,
    ...DEFAULT_HIGHLIGHTER_COLORS,
    ...DEFAULT_LASER_COLORS,
  ].map((c) => [c.value.toLowerCase(), c.label])
);

function getColorLabel(value: string): string {
  return COLOR_LABEL_MAP.get(value.toLowerCase()) ?? value.toUpperCase();
}

const LINE_COLOR_SWATCHES = [
  { value: 'auto', label: 'Auto' },
  { value: '#64748b', label: 'Schiefer' },
  { value: '#9c8c74', label: 'Sepia' },
  { value: '#3b82f6', label: 'Blau' },
  { value: '#059669', label: 'Grün' },
  { value: '#a855f7', label: 'Violett' },
  { value: '#e2e8f0', label: 'Hell' },
];

const SHAPE_SIZES = [
  { label: 'S', value: 2 },
  { label: 'M', value: 3.2 },
  { label: 'L', value: 5.5 },
  { label: 'XL', value: 9 },
];

const PATTERN_OPTIONS: { value: PaperPattern; label: string }[] = [
  { value: 'blank', label: 'Blanko' },
  { value: 'lined', label: 'Zeilen' },
  { value: 'grid', label: 'Kästchen' },
  { value: 'dots', label: 'Punkte' },
];

type ShapeTool = 'auto-shape' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'triangle';

const CLASSIC_SHAPE_TOOL_ITEMS: {
  id: Exclude<ShapeTool, 'auto-shape'>;
  label: string;
  description: string;
}[] = [
  { id: 'line', label: 'Linie', description: 'Gerade Strecke' },
  { id: 'arrow', label: 'Pfeil', description: 'Gerichteter Pfeil' },
  { id: 'rect', label: 'Rechteck', description: 'Rahmen / Kasten' },
  { id: 'ellipse', label: 'Ellipse', description: 'Kreis / Oval' },
  { id: 'triangle', label: 'Dreieck', description: 'Gleichschenklig' },
];

const SHAPE_TOOL_LABEL_MAP = new Map<ShapeTool, string>([
  ['auto-shape', 'Freihand-Form'],
  ...CLASSIC_SHAPE_TOOL_ITEMS.map((item): [ShapeTool, string] => [item.id, item.label]),
]);

function isShapeTool(t: DrawingTool): t is ShapeTool {
  return (
    t === 'auto-shape' ||
    t === 'line' ||
    t === 'arrow' ||
    t === 'rect' ||
    t === 'ellipse' ||
    t === 'triangle'
  );
}

function isSecondaryTool(t: DrawingTool): boolean {
  return t === 'select' || t === 'scribble' || t === 'occlusion';
}

function PenPreviewCanvas(props: {
  penStyle: PenStyle;
  color: string;
  width: number;
  nibAngle: number;
  nibFlatness: number;
  brushDynamics: number;
}) {
  let canvasRef: HTMLCanvasElement | undefined;

  createEffect(() => {
    const canvas = canvasRef;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = 196;
    const cssH = 42;
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, targetW, targetH);
    ctx.save();
    ctx.scale(dpr, dpr);
    const sample = createPenPreviewStroke(props.penStyle, props.color, props.width, {
      nibAngle: props.nibAngle,
      nibFlatness: props.nibFlatness,
      brushDynamics: props.brushDynamics,
    });
    drawStyledPenStroke(ctx, sample, props.color);
    ctx.restore();
  });

  return <canvas ref={canvasRef} class="pen-preview-canvas" width={196} height={42} />;
}

const QUICK_APPEND_PRESETS = [
  { label: 'A4 Hoch', width: 794, height: 1123 },
  { label: 'A4 Quer', width: 1123, height: 794 },
  { label: '16:9 Whiteboard', width: 1280, height: 720 },
  { label: 'Quadrat', width: 1000, height: 1000 },
];

interface AppleTouch extends Touch {
  touchType?: 'direct' | 'stylus';
}

const MIN_ZOOM = 0.45;
const MAX_ZOOM = 3.5;

const PEN_COLOR_KEY = 'solid-notes:pen-color';
const HIGHLIGHTER_COLOR_KEY = 'solid-notes:highlighter-color';
const PEN_PALETTE_KEY = 'solid-notes:pen-palette';
const HIGHLIGHTER_PALETTE_KEY = 'solid-notes:highlighter-palette';
const PEN_COLOR_INDEX_KEY = 'solid-notes:pen-color-index';
const HIGHLIGHTER_COLOR_INDEX_KEY = 'solid-notes:highlighter-color-index';
const PEN_STYLE_KEY = 'solid-notes:pen-style';
const PEN_WIDTHS_KEY = 'solid-notes:pen-widths';
const FOUNTAIN_ANGLE_KEY = 'solid-notes:fountain-nib-angle';
const FOUNTAIN_FLATNESS_KEY = 'solid-notes:fountain-flatness';
const BRUSH_DYNAMICS_KEY = 'solid-notes:brush-dynamics';
const SHAPE_TOOL_KEY = 'solid-notes:shape-tool';
const SHAPE_FILL_KEY = 'solid-notes:shape-fill';
const SHAPE_SNAP_KEY = 'solid-notes:shape-snap';
const LASER_COLOR_KEY = 'solid-notes:laser-color';
const LASER_PALETTE_KEY = 'solid-notes:laser-palette';
const LASER_COLOR_INDEX_KEY = 'solid-notes:laser-color-index';
const LASER_MODE_KEY = 'solid-notes:laser-mode';
const LASER_SIZE_KEY = 'solid-notes:laser-size';
const LASER_FADE_KEY = 'solid-notes:laser-fade';
const FIT_TO_WIDTH_KEY = 'solid-notes:fit-to-width';
const LASSO_LAYERS_KEY = 'solid-notes:lasso-layers';

function loadStoredLassoLayers(): LassoLayerFilter {
  try {
    const raw = localStorage.getItem(LASSO_LAYERS_KEY);
    if (!raw) return { ...DEFAULT_LASSO_LAYERS };
    const parsed = JSON.parse(raw) as Partial<LassoLayerFilter>;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_LASSO_LAYERS };
    const next: LassoLayerFilter = {
      strokes: typeof parsed.strokes === 'boolean' ? parsed.strokes : true,
      highlighter: typeof parsed.highlighter === 'boolean' ? parsed.highlighter : true,
      texts: typeof parsed.texts === 'boolean' ? parsed.texts : true,
      images: typeof parsed.images === 'boolean' ? parsed.images : true,
      background: typeof parsed.background === 'boolean' ? parsed.background : false,
    };
    return countActiveLassoLayers(next) > 0 ? next : { ...DEFAULT_LASSO_LAYERS };
  } catch {
    return { ...DEFAULT_LASSO_LAYERS };
  }
}

function loadStoredLaserMode(): LaserMode {
  try {
    const raw = localStorage.getItem(LASER_MODE_KEY);
    if (raw === 'dot' || raw === 'line') return raw;
  } catch {
    // ignore
  }
  return 'dot';
}

function loadStoredLaserFade(): LaserFadePreset {
  try {
    const raw = localStorage.getItem(LASER_FADE_KEY);
    if (raw === 'short' || raw === 'medium' || raw === 'long') return raw;
  } catch {
    // ignore
  }
  return 'medium';
}

function loadStoredShapeTool(): ShapeTool {
  try {
    const raw = localStorage.getItem(SHAPE_TOOL_KEY);
    if (
      raw === 'auto-shape' ||
      raw === 'line' ||
      raw === 'arrow' ||
      raw === 'rect' ||
      raw === 'ellipse' ||
      raw === 'triangle'
    ) {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'auto-shape';
}

function loadStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === '1' || raw === 'true') return true;
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // ignore
  }
  return fallback;
}

function loadStoredPenStyle(): PenStyle {
  try {
    const raw = localStorage.getItem(PEN_STYLE_KEY);
    if (raw === 'ballpoint' || raw === 'fountain' || raw === 'brush') return raw;
  } catch {
    // ignore
  }
  return 'ballpoint';
}

function loadStoredPenWidths(): Record<PenStyle, number> {
  const defaults: Record<PenStyle, number> = {
    ballpoint: PEN_STYLE_CONFIGS.ballpoint.defaultWidth,
    fountain: PEN_STYLE_CONFIGS.fountain.defaultWidth,
    brush: PEN_STYLE_CONFIGS.brush.defaultWidth,
  };
  try {
    const raw = localStorage.getItem(PEN_WIDTHS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return defaults;
    const out = { ...defaults };
    for (const style of PEN_STYLE_ORDER) {
      const cfg = PEN_STYLE_CONFIGS[style];
      const val = parsed[style];
      if (typeof val === 'number' && Number.isFinite(val)) {
        out[style] = Math.max(cfg.minWidth, Math.min(cfg.maxWidth, val));
      }
    }
    return out;
  } catch {
    return defaults;
  }
}

function loadStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const val = Number(raw);
      if (Number.isFinite(val)) return Math.max(min, Math.min(max, val));
    }
  } catch {
    // ignore
  }
  return fallback;
}

function normalizeStoredColor(val: unknown, allowAuto: boolean): string | null {
  if (typeof val !== 'string') return null;
  if (allowAuto && val === 'auto') return 'auto';
  if (/^#[0-9a-fA-F]{6}$/.test(val)) return val.toLowerCase();
  return null;
}

function loadStoredPalette(
  paletteKey: string,
  defaults: readonly { value: string; label: string }[],
  allowAuto: boolean,
  legacyActiveColorKey: string
): string[] {
  const fallback = defaults.map((d) => d.value);
  try {
    const raw = localStorage.getItem(paletteKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length === defaults.length) {
        const normalized = parsed.map((item) => normalizeStoredColor(item, allowAuto));
        if (normalized.every((item): item is string => item !== null)) {
          return normalized;
        }
      }
    }
    // Seamless migration if the user previously had an active custom color
    const legacyActive = normalizeStoredColor(
      localStorage.getItem(legacyActiveColorKey),
      allowAuto
    );
    if (
      legacyActive &&
      !fallback.some((c) => c.toLowerCase() === legacyActive.toLowerCase())
    ) {
      const migrated = [...fallback];
      migrated[migrated.length - 1] = legacyActive;
      return migrated;
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function loadStoredColorIndex(
  indexKey: string,
  palette: string[],
  legacyActiveColorKey: string,
  allowAuto: boolean
): number {
  try {
    const raw = localStorage.getItem(indexKey);
    if (raw !== null) {
      const idx = Number.parseInt(raw, 10);
      if (Number.isInteger(idx) && idx >= 0 && idx < palette.length) {
        return idx;
      }
    }
    const legacyActive = normalizeStoredColor(
      localStorage.getItem(legacyActiveColorKey),
      allowAuto
    );
    if (legacyActive) {
      const matchIdx = palette.findIndex(
        (c) => c.toLowerCase() === legacyActive.toLowerCase()
      );
      if (matchIdx >= 0) return matchIdx;
    }
  } catch {
    // ignore storage errors
  }
  return 0;
}

function saveStorageValue(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}

export function DrawingCanvas(props: DrawingCanvasProps) {
  const [tool, setTool] = createSignal<DrawingTool>('pen');
  let lastNonScribbleTool: DrawingTool = 'pen';

  const initialPenPalette = loadStoredPalette(
    PEN_PALETTE_KEY,
    DEFAULT_PEN_COLORS,
    true,
    PEN_COLOR_KEY
  );
  const initialHighlighterPalette = loadStoredPalette(
    HIGHLIGHTER_PALETTE_KEY,
    DEFAULT_HIGHLIGHTER_COLORS,
    false,
    HIGHLIGHTER_COLOR_KEY
  );
  const initialLaserPalette = loadStoredPalette(
    LASER_PALETTE_KEY,
    DEFAULT_LASER_COLORS,
    false,
    LASER_COLOR_KEY
  );

  const [penPalette, setPenPalette] = createSignal<string[]>(initialPenPalette);
  const [penColorIndex, setPenColorIndex] = createSignal<number>(
    loadStoredColorIndex(PEN_COLOR_INDEX_KEY, initialPenPalette, PEN_COLOR_KEY, true)
  );
  const [highlighterPalette, setHighlighterPalette] = createSignal<string[]>(
    initialHighlighterPalette
  );
  const [highlighterColorIndex, setHighlighterColorIndex] = createSignal<number>(
    loadStoredColorIndex(
      HIGHLIGHTER_COLOR_INDEX_KEY,
      initialHighlighterPalette,
      HIGHLIGHTER_COLOR_KEY,
      false
    )
  );
  const [laserPalette, setLaserPalette] = createSignal<string[]>(initialLaserPalette);
  const [laserColorIndex, setLaserColorIndex] = createSignal<number>(
    loadStoredColorIndex(
      LASER_COLOR_INDEX_KEY,
      initialLaserPalette,
      LASER_COLOR_KEY,
      false
    )
  );
  const [laserMode, setLaserMode] = createSignal<LaserMode>(loadStoredLaserMode());
  const [laserSize, setLaserSize] = createSignal<number>(
    loadStoredNumber(LASER_SIZE_KEY, 10, 4, 28)
  );
  const [laserFade, setLaserFade] = createSignal<LaserFadePreset>(loadStoredLaserFade());

  const penColor = createMemo(
    () => penPalette()[penColorIndex()] ?? DEFAULT_PEN_COLORS[0].value
  );
  const highlighterColor = createMemo(
    () => highlighterPalette()[highlighterColorIndex()] ?? DEFAULT_HIGHLIGHTER_COLORS[0].value
  );
  const laserColor = createMemo(
    () => laserPalette()[laserColorIndex()] ?? DEFAULT_LASER_COLORS[0].value
  );

  createEffect(() => saveStorageValue(PEN_PALETTE_KEY, JSON.stringify(penPalette())));
  createEffect(() =>
    saveStorageValue(HIGHLIGHTER_PALETTE_KEY, JSON.stringify(highlighterPalette()))
  );
  createEffect(() => saveStorageValue(LASER_PALETTE_KEY, JSON.stringify(laserPalette())));
  createEffect(() => saveStorageValue(PEN_COLOR_INDEX_KEY, String(penColorIndex())));
  createEffect(() =>
    saveStorageValue(HIGHLIGHTER_COLOR_INDEX_KEY, String(highlighterColorIndex()))
  );
  createEffect(() => saveStorageValue(LASER_COLOR_INDEX_KEY, String(laserColorIndex())));
  createEffect(() => saveStorageValue(PEN_COLOR_KEY, penColor()));
  createEffect(() => saveStorageValue(HIGHLIGHTER_COLOR_KEY, highlighterColor()));
  createEffect(() => saveStorageValue(LASER_COLOR_KEY, laserColor()));
  createEffect(() => saveStorageValue(LASER_MODE_KEY, laserMode()));
  createEffect(() => saveStorageValue(LASER_SIZE_KEY, String(laserSize())));
  createEffect(() => saveStorageValue(LASER_FADE_KEY, laserFade()));

  const [penStyle, setPenStyle] = createSignal<PenStyle>(loadStoredPenStyle());
  const [penWidths, setPenWidths] = createSignal<Record<PenStyle, number>>(
    loadStoredPenWidths()
  );
  const [fountainNibAngle, setFountainNibAngle] = createSignal<number>(
    loadStoredNumber(FOUNTAIN_ANGLE_KEY, DEFAULT_FOUNTAIN_NIB_ANGLE, 0, 175)
  );
  const [fountainFlatness, setFountainFlatness] = createSignal<number>(
    loadStoredNumber(FOUNTAIN_FLATNESS_KEY, DEFAULT_FOUNTAIN_FLATNESS, 0.15, 0.8)
  );
  const [brushDynamics, setBrushDynamics] = createSignal<number>(
    loadStoredNumber(BRUSH_DYNAMICS_KEY, DEFAULT_BRUSH_DYNAMICS, 0.55, 1.45)
  );
  const [shapeWidth, setShapeWidth] = createSignal<number>(3.2);
  const [shapeFill, setShapeFill] = createSignal<boolean>(
    loadStoredBool(SHAPE_FILL_KEY, false)
  );
  const [shapeSnapToOthers, setShapeSnapToOthers] = createSignal<boolean>(
    loadStoredBool(SHAPE_SNAP_KEY, true)
  );
  const [highlighterWidth, setHighlighterWidth] = createSignal<number>(24);
  const [eraserSize, setEraserSize] = createSignal<number>(18);
  const [textFontSize, setTextFontSize] = createSignal<number>(24);
  const [textFontFamily, setTextFontFamily] = createSignal<CanvasFontFamily>('sans');
  const [textBold, setTextBold] = createSignal<boolean>(false);

  const penStyleConfig = createMemo(() => PEN_STYLE_CONFIGS[penStyle()]);
  const penWidth = createMemo(
    () => penWidths()[penStyle()] ?? penStyleConfig().defaultWidth
  );
  const setCurrentPenWidth = (w: number) => {
    const style = penStyle();
    const cfg = PEN_STYLE_CONFIGS[style];
    const clamped = Math.max(cfg.minWidth, Math.min(cfg.maxWidth, w));
    setPenWidths((prev) => ({ ...prev, [style]: clamped }));
  };

  createEffect(() => saveStorageValue(PEN_STYLE_KEY, penStyle()));
  createEffect(() => saveStorageValue(PEN_WIDTHS_KEY, JSON.stringify(penWidths())));
  createEffect(() => saveStorageValue(FOUNTAIN_ANGLE_KEY, String(fountainNibAngle())));
  createEffect(() => saveStorageValue(FOUNTAIN_FLATNESS_KEY, String(fountainFlatness())));
  createEffect(() => saveStorageValue(BRUSH_DYNAMICS_KEY, String(brushDynamics())));

  const [zoom, setZoom] = createSignal<number>(1);
  const [fitToWidth, setFitToWidth] = createSignal<boolean>(
    loadStoredBool(FIT_TO_WIDTH_KEY, false)
  );
  const [infiniteZoom, setInfiniteZoom] = createSignal<number>(1);
  const [liveZoomPreview, setLiveZoomPreview] = createSignal<number | null>(null);
  const [livePinchStartZoom, setLivePinchStartZoom] = createSignal<number | null>(null);
  const [viewportWidth, setViewportWidth] = createSignal<number>(720);
  const [viewportHeight, setViewportHeight] = createSignal<number>(600);
  const [viewportEl, setViewportEl] = createSignal<HTMLDivElement | undefined>(undefined);
  const [lastPointerType, setLastPointerType] = createSignal<string | null>(null);
  const [presentHudHidden, setPresentHudHidden] = createSignal<boolean>(false);
  let zoomBeforePresentation = 1;
  let fitToWidthBeforePresentation = false;

  createEffect(() => saveStorageValue(FIT_TO_WIDTH_KEY, fitToWidth() ? '1' : '0'));

  const effSettings = () => props.store.effectiveSettings();
  const canvasMode = () => effSettings().canvasMode;
  const isInfiniteMode = () => canvasMode() === 'infinite';
  const stylusOnly = () => effSettings().stylusOnly;
  const stabilization = () => effSettings().stabilization;
  const pressureSensitivity = () => effSettings().pressureSensitivity;
  const drawAndHoldShapes = () => effSettings().drawAndHoldShapes;
  const oneFingerScroll = () => effSettings().oneFingerScroll;
  const palmSensitivity = () => effSettings().palmSensitivity;
  const pinchZoomEnabled = () => effSettings().pinchZoomEnabled;
  const scrollMomentum = () => effSettings().scrollMomentum;
  const showSheetHeaders = () => effSettings().showSheetHeaders;

  const palmProfile = createMemo(() => getPalmProfile(palmSensitivity()));

  const setStylusOnlyPersisted = (next: boolean) => {
    const currNote = props.store.activeNote();
    if (currNote?.settings?.stylusOnly !== undefined) {
      props.store.updateNoteSettings({ stylusOnly: next }, currNote.id);
    } else {
      props.store.updateSettings({ stylusOnly: next });
    }
  };

  const setDrawAndHoldPersisted = (next: boolean) => {
    const currNote = props.store.activeNote();
    if (currNote?.settings?.drawAndHoldShapes !== undefined) {
      props.store.updateNoteSettings({ drawAndHoldShapes: next }, currNote.id);
    } else {
      props.store.updateSettings({ drawAndHoldShapes: next });
    }
  };

  const [penMenuOpen, setPenMenuOpen] = createSignal<boolean>(false);
  const [lassoMenuOpen, setLassoMenuOpen] = createSignal<boolean>(false);
  const [shapeMenuOpen, setShapeMenuOpen] = createSignal<boolean>(false);
  const [laserMenuOpen, setLaserMenuOpen] = createSignal<boolean>(false);
  const [moreToolsMenuOpen, setMoreToolsMenuOpen] = createSignal<boolean>(false);
  const [activeShapeTool, setActiveShapeTool] = createSignal<ShapeTool>(
    loadStoredShapeTool()
  );
  const [paperMenuOpen, setPaperMenuOpen] = createSignal<boolean>(false);
  const [sizeMenuOpen, setSizeMenuOpen] = createSignal<boolean>(false);
  const [overviewOpen, setOverviewOpen] = createSignal<boolean>(false);
  const [overviewAutoCreator, setOverviewAutoCreator] = createSignal<boolean>(false);
  const [isDragOver, setIsDragOver] = createSignal<boolean>(false);
  const [importProgress, setImportProgress] = createSignal<string | null>(null);

  const [stageSize, setStageSize] = createSignal({ width: 800, height: 600 });
  const [rulerState, setRulerState] = createSignal<RulerState>({
    visible: false,
    cx: 400,
    cy: 260,
    angleDeg: 0,
  });
  const [rulerActiveEdge, setRulerActiveEdge] = createSignal<{
    side: RulerSide;
    lengthCm: string;
  } | null>(null);
  let rulerPositionedOnce = false;

  createEffect(() => saveStorageValue(SHAPE_TOOL_KEY, activeShapeTool()));
  createEffect(() => saveStorageValue(SHAPE_FILL_KEY, shapeFill() ? '1' : '0'));
  createEffect(() => saveStorageValue(SHAPE_SNAP_KEY, shapeSnapToOthers() ? '1' : '0'));

  const [editingText, setEditingText] = createSignal<EditingTextState | null>(null);
  const [selectedImage, setSelectedImage] = createSignal<SelectedImageState | null>(null);
  const [lassoSelection, setLassoSelection] = createSignal<LassoSelection | null>(null);
  const [pdfLassoSelection, setPdfLassoSelection] = createSignal<PdfLassoSelection | null>(null);
  const [lassoLayers, setLassoLayers] = createSignal<LassoLayerFilter>(loadStoredLassoLayers());

  createEffect(() => saveStorageValue(LASSO_LAYERS_KEY, JSON.stringify(lassoLayers())));

  const toggleLassoLayer = (key: keyof LassoLayerFilter) => {
    setLassoLayers((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (countActiveLassoLayers(next) === 0) {
        props.store.showToast('Mindestens eine Ebene bleibt im Lasso aktiv');
        return prev;
      }
      return next;
    });
  };

  const resetLassoLayers = () => {
    setLassoLayers({ ...DEFAULT_LASSO_LAYERS });
  };
  const [occlusionDisplayMode, setOcclusionDisplayMode] =
    createSignal<OcclusionDisplayMode>('edit');
  const [selectedOcclusion, setSelectedOcclusion] =
    createSignal<SelectedOcclusionState | null>(null);
  const [revealedOcclusionIds, setRevealedOcclusionIds] = createSignal<Set<string>>(
    new Set()
  );
  const [occlusionPracticeDraw, setOcclusionPracticeDraw] = createSignal<boolean>(true);
  const [occlusionPracticeClearToken, setOcclusionPracticeClearToken] =
    createSignal<number>(0);
  const [occlusionPracticeHasStrokes, setOcclusionPracticeHasStrokes] =
    createSignal<boolean>(false);
  const [studyCompareMode, setStudyCompareMode] =
    createSignal<OcclusionStudyCompareMode>(
      (() => {
        try {
          const saved = localStorage.getItem('solid-notes:v1:canvasStudyCompareMode');
          if (saved === 'instant' || saved === 'deferred') return saved;
        } catch {
          // ignore
        }
        return 'deferred';
      })()
    );
  const [deferredPhase, setDeferredPhase] = createSignal<'answering' | 'comparing'>(
    'answering'
  );
  const [studyPairDirection, setStudyPairDirection] =
    createSignal<OcclusionPairDirection>('ab');
  const [showPracticeStrokes, setShowPracticeStrokes] = createSignal<boolean>(true);
  const [studyActiveTargetIds, setStudyActiveTargetIds] =
    createSignal<Set<string> | null>(null);
  const [studyGrades, setStudyGrades] = createSignal<Map<string, OcclusionGrade>>(
    new Map()
  );
  const [studyFocusedId, setStudyFocusedId] = createSignal<string | null>(null);

  createEffect(() => {
    saveStorageValue('solid-notes:v1:canvasStudyCompareMode', studyCompareMode());
  });

  const allNoteOcclusions = createMemo(() => {
    const n = props.store.activeNote();
    const out: { pageId: string; occ: CanvasOcclusionItem }[] = [];
    if (!n) return out;
    for (const p of n.pages) {
      for (const occ of p.occlusions ?? []) {
        out.push({ pageId: p.id, occ });
      }
    }
    return out;
  });

  const totalNoteOcclusions = createMemo(() => allNoteOcclusions().length);

  const hasNotePairs = createMemo(() =>
    allNoteOcclusions().some((entry) => Boolean(entry.occ.pairId))
  );

  // Visible "Gegeben" prompt boxes in bidirectional A↔B study mode
  const studyPromptIds = createMemo<Set<string>>(() => {
    const dir = studyPairDirection();
    const out = new Set<string>();
    if (dir === 'both') return out;
    for (const { occ } of allNoteOcclusions()) {
      if (!occ.pairId) continue;
      const role = occ.pairRole ?? 'a';
      if (dir === 'ab' && role === 'a') out.add(occ.id);
      if (dir === 'ba' && role === 'b') out.add(occ.id);
    }
    return out;
  });

  // Active target occlusion spots to be answered & compared in the current run
  const studyTargetEntries = createMemo(() => {
    const prompts = studyPromptIds();
    const subset = studyActiveTargetIds();
    return allNoteOcclusions().filter(({ occ }) => {
      if (prompts.has(occ.id)) return false;
      if (subset && !subset.has(occ.id)) return false;
      return true;
    });
  });

  const studyAllowIndividualPeek = createMemo(() => {
    if (studyCompareMode() === 'instant') return true;
    return deferredPhase() === 'comparing';
  });

  const studyGradeStats = createMemo(() => {
    const grades = studyGrades();
    const targets = studyTargetEntries();
    let correct = 0;
    let wrong = 0;
    for (const { occ } of targets) {
      const g = grades.get(occ.id);
      if (g === 'correct') correct += 1;
      else if (g === 'wrong') wrong += 1;
    }
    return { total: targets.length, correct, wrong, graded: correct + wrong };
  });

  const focusStudyOcclusionById = (occId: string | null) => {
    setStudyFocusedId(occId);
    if (!occId) return;
    const entry = allNoteOcclusions().find((e) => e.occ.id === occId);
    if (!entry) return;
    if (isInfiniteMode()) {
      props.store.setActivePage(entry.pageId);
      requestAnimationFrame(() => {
        infiniteHandle?.focusWorldRect({
          x: entry.occ.x,
          y: entry.occ.y,
          width: entry.occ.width,
          height: entry.occ.height,
        });
      });
    } else {
      props.store.setActivePage(entry.pageId);
      requestAnimationFrame(() => {
        const el = viewportRef?.querySelector<HTMLElement>(
          `.canvas-occlusion-box[data-occ-id="${occId}"]`
        );
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        } else {
          scrollToPage(entry.pageId);
        }
      });
    }
  };

  const stepStudyFocus = (delta: -1 | 1) => {
    const targets = studyTargetEntries();
    if (targets.length === 0) return;
    const currId = studyFocusedId();
    const currIdx = currId ? targets.findIndex((t) => t.occ.id === currId) : -1;
    const nextIdx =
      currIdx < 0
        ? delta > 0
          ? 0
          : targets.length - 1
        : (currIdx + delta + targets.length) % targets.length;
    focusStudyOcclusionById(targets[nextIdx].occ.id);
  };

  const studyFocusIndex = createMemo(() => {
    const currId = studyFocusedId();
    if (!currId) return -1;
    return studyTargetEntries().findIndex((t) => t.occ.id === currId);
  });

  const startCanvasStudySession = (options?: {
    compareMode?: OcclusionStudyCompareMode;
    pairDir?: OcclusionPairDirection;
    subsetIds?: Set<string> | null;
    clearInk?: boolean;
  }) => {
    if (options?.compareMode) setStudyCompareMode(options.compareMode);
    if (options?.pairDir) setStudyPairDirection(options.pairDir);
    if (options?.subsetIds !== undefined) setStudyActiveTargetIds(options.subsetIds);
    else setStudyActiveTargetIds(null);

    setSelectedOcclusion(null);
    setRevealedOcclusionIds(new Set<string>());
    setDeferredPhase('answering');
    setShowPracticeStrokes(true);
    setStudyGrades(new Map<string, OcclusionGrade>());
    setStudyFocusedId(null);
    setOcclusionDisplayMode('study');
    setOcclusionPracticeDraw(true);
    if (
      tool() === 'occlusion' ||
      tool() === 'select' ||
      tool() === 'lasso' ||
      tool() === 'laser'
    ) {
      setTool('pen');
    }
    if (options?.clearInk !== false) {
      setOcclusionPracticeClearToken((n) => n + 1);
      setOcclusionPracticeHasStrokes(false);
    }
  };

  const finishDeferredAndCompare = () => {
    const targets = studyTargetEntries();
    const nextRevealed = new Set<string>();
    for (const { occ } of targets) {
      nextRevealed.add(occ.id);
    }
    setRevealedOcclusionIds(nextRevealed);
    setDeferredPhase('comparing');
    setShowPracticeStrokes(true);
    if (targets.length > 0) {
      focusStudyOcclusionById(targets[0].occ.id);
    }
    props.store.showToast(
      `Alle ${targets.length} Stellen aufgedeckt — vergleiche deine Antworten direkt im Canvas`
    );
  };

  const retryWrongOcclusions = () => {
    const grades = studyGrades();
    const wrongIds = new Set<string>();
    for (const { occ } of studyTargetEntries()) {
      if (grades.get(occ.id) === 'wrong') {
        wrongIds.add(occ.id);
      }
    }
    if (wrongIds.size === 0) return;
    startCanvasStudySession({
      subsetIds: wrongIds,
      clearInk: true,
    });
    const firstId = [...wrongIds][0];
    if (firstId) focusStudyOcclusionById(firstId);
    props.store.showToast(
      `${wrongIds.size} ${wrongIds.size === 1 ? 'Stelle' : 'Stellen'} zum nochmal Üben verdeckt`
    );
  };

  const handleGradeOcclusion = (occId: string, grade: OcclusionGrade) => {
    setStudyGrades((prev) => {
      const next = new Map(prev);
      if (next.get(occId) === grade) {
        next.delete(occId);
      } else {
        next.set(occId, grade);
      }
      return next;
    });

    // Also sync self-grade seamlessly with SM-2 flashcard progress
    const n = props.store.activeNote();
    const entry = allNoteOcclusions().find((e) => e.occ.id === occId);
    if (n && entry) {
      const { pageId, occ } = entry;
      const rating = grade === 'correct' ? 'good' : 'again';
      if (occ.pairId) {
        const dirKey = occ.pairRole === 'a' ? 'ba' : 'ab';
        props.store.reviewFlashcard(`occp:${n.id}:${pageId}:${occ.pairId}:${dirKey}`, rating);
      } else if (occ.groupId) {
        props.store.reviewFlashcard(`occg:${n.id}:${pageId}:${occ.groupId}`, rating);
      } else {
        props.store.reviewFlashcard(`occ:${n.id}:${pageId}:${occ.id}`, rating);
      }
    }
  };

  const toggleRevealOcclusion = (id: string) => {
    if (!studyAllowIndividualPeek()) return;
    setRevealedOcclusionIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allOcclusionsRevealed = createMemo(() => {
    const targets = studyTargetEntries();
    if (targets.length === 0) return false;
    const rev = revealedOcclusionIds();
    return targets.every(({ occ }) => rev.has(occ.id));
  });

  const toggleRevealAllOcclusions = () => {
    const targets = studyTargetEntries();
    if (targets.length === 0) return;
    if (allOcclusionsRevealed()) {
      setRevealedOcclusionIds(new Set<string>());
      if (studyCompareMode() === 'deferred') {
        setDeferredPhase('answering');
      }
    } else {
      const all = new Set<string>(targets.map((t) => t.occ.id));
      setRevealedOcclusionIds(all);
      if (studyCompareMode() === 'deferred') {
        setDeferredPhase('comparing');
      }
    }
  };

  // Unified Canvas Export modal (Pages & Infinite) + interactive region picker state
  const [exportDialogOpen, setExportDialogOpen] = createSignal<boolean>(false);
  const [infiniteExportScope, setInfiniteExportScope] =
    createSignal<InfiniteExportScope>('viewport');
  const [infiniteExportViewport, setInfiniteExportViewport] =
    createSignal<InfiniteViewportSnapshot | null>(null);
  const [infiniteExportRegion, setInfiniteExportRegion] = createSignal<WorldRect | null>(null);
  const [isPickingExportRegion, setIsPickingExportRegion] = createSignal<boolean>(false);
  let exportRegionBackupBeforePick: WorldRect | null = null;

  // Clear custom export region when switching note/page or mode
  createEffect(() => {
    void props.store.activeNoteId();
    void props.store.activePage()?.id;
    const inf = isInfiniteMode();
    setInfiniteExportRegion(null);
    if (!inf) {
      setIsPickingExportRegion(false);
    }
    setSelectedOcclusion(null);
  });

  // Reset inline Canvas study session ONLY when switching to a different note (NOT when scrolling between pages!)
  createEffect(() => {
    void props.store.activeNoteId();
    setRevealedOcclusionIds(new Set<string>());
    setDeferredPhase('answering');
    setStudyActiveTargetIds(null);
    setStudyGrades(new Map<string, OcclusionGrade>());
    setStudyFocusedId(null);
    setShowPracticeStrokes(true);
    setOcclusionPracticeHasStrokes(false);
    setOcclusionPracticeClearToken((n) => n + 1);
  });

  let stageWrapperRef: HTMLDivElement | undefined;
  let viewportRef: HTMLDivElement | undefined;
  let scrollContentRef: HTMLDivElement | undefined;
  let zoomStageRef: HTMLDivElement | undefined;
  let infiniteHandle: InfiniteCanvasHandle | null = null;
  let penMenuRef: HTMLDivElement | undefined;
  let lassoMenuRef: HTMLDivElement | undefined;
  let shapeMenuRef: HTMLDivElement | undefined;
  let laserMenuRef: HTMLDivElement | undefined;
  let moreToolsMenuRef: HTMLDivElement | undefined;
  let paperMenuRef: HTMLDivElement | undefined;
  let sizeMenuRef: HTMLDivElement | undefined;
  let imageFileInputRef: HTMLInputElement | undefined;
  let pageImportInputRef: HTMLInputElement | undefined;

  const pageElements = new Map<string, HTMLDivElement>();
  const touchAbortCallbacks = new Map<string, () => void>();
  let penContactNotifier: (() => void) | null = null;
  let scrollRafId: number | null = null;
  let ignoreScrollSyncUntil = 0;
  let autoEnabledStylusOnce = false;

  const handlePointerTypeDetected = (pointerType: string) => {
    setLastPointerType(pointerType);
    if (
      pointerType === 'pen' &&
      props.store.settings().autoEnableStylusOnly &&
      !autoEnabledStylusOnce &&
      !stylusOnly() &&
      typeof navigator !== 'undefined' &&
      navigator.maxTouchPoints > 0
    ) {
      autoEnabledStylusOnce = true;
      setStylusOnlyPersisted(true);
      props.store.showToast(
        'Stift erkannt — Stift schreibt · 1 Finger scrollt · 2 Finger zoomen'
      );
    }
  };

  const note = () => props.store.activeNote();
  const pages = () => note()?.pages ?? [];
  const pageIds = createMemo(
    () => pages().map((p) => p.id),
    undefined,
    {
      equals: (prev, next) =>
        prev.length === next.length && prev.every((id, i) => id === next[i]),
    }
  );
  const page = () => props.store.activePage();
  const pageIndex = () => props.store.activePageIndex();
  const paperConfig = () => page()?.paperConfig ?? DEFAULT_PAPER_CONFIG;
  const isPresenting = () => props.store.isPresenting();

  const visiblePageIds = createMemo(
    () => {
      if (isPresenting()) {
        const activeId = page()?.id;
        if (activeId) return [activeId];
        const first = pageIds()[0];
        return first ? [first] : [];
      }
      return pageIds();
    },
    undefined,
    {
      equals: (prev, next) =>
        prev.length === next.length && prev.every((id, i) => id === next[i]),
    }
  );

  const baseFitScale = createMemo(() => {
    const list = pages();
    const maxW = list.reduce((m, p) => Math.max(m, p.width), 960);
    const availableW = Math.max(260, Math.floor(viewportWidth() - 48));
    return Math.min(1, availableW / maxW);
  });

  const getScaleForPageSize = (pageWidth: number, pageHeight: number): number => {
    if (isPresenting()) {
      const availW = Math.max(240, viewportWidth() - 28);
      const availH = Math.max(240, viewportHeight() - 28);
      const fit = Math.min(
        availW / Math.max(1, pageWidth),
        availH / Math.max(1, pageHeight)
      );
      return fit * zoom();
    }
    if (fitToWidth()) {
      const availableW = Math.max(260, Math.floor(viewportWidth() - 48));
      return availableW / Math.max(1, pageWidth);
    }
    return baseFitScale() * zoom();
  };

  const getScaleForPageId = (pageId: string): number => {
    const target = pages().find((p) => p.id === pageId) ?? page();
    if (!target) return baseFitScale() * zoom();
    return getScaleForPageSize(target.width, target.height);
  };

  // Scale of the currently active page (uniform across pages in manual mode, per-page width in fitToWidth mode)
  const docScale = createMemo(() => {
    const p = page();
    if (!p) return baseFitScale() * zoom();
    return getScaleForPageSize(p.width, p.height);
  });

  // Equivalent manual `zoom()` factor matching a page's current visual scale (for seamless exit from fitToWidth)
  const getEquivalentManualZoom = (targetPageId?: string | null): number => {
    const base = baseFitScale();
    if (base <= 0) return zoom();
    const target =
      (targetPageId ? pages().find((p) => p.id === targetPageId) : undefined) ?? page();
    if (!target) return zoom();
    const pageScale = getScaleForPageSize(target.width, target.height);
    return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pageScale / base));
  };

  const displayedZoomPercent = createMemo(() => {
    if (isInfiniteMode()) {
      return infiniteZoom() * 100;
    }
    const preview = liveZoomPreview();
    if (preview !== null) {
      return preview * 100;
    }
    if (fitToWidth() && !isPresenting()) {
      const base = baseFitScale();
      const activeScale = docScale();
      return (base > 0 ? activeScale / base : 1) * 100;
    }
    return zoom() * 100;
  });

  const findViewportSheetAnchor = (clientX: number, clientY: number) => {
    const vp = viewportRef;
    if (!vp) return null;
    const sheets = vp.querySelectorAll<HTMLElement>('.canvas-sheet');
    let bestEl: HTMLElement | null = null;
    let bestDist = Infinity;
    let bestRect: DOMRect | null = null;

    sheets.forEach((sheet) => {
      const rect = sheet.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const clampedX = Math.max(rect.left, Math.min(rect.right, clientX));
      const clampedY = Math.max(rect.top, Math.min(rect.bottom, clientY));
      const d = Math.hypot(clientX - clampedX, clientY - clampedY);
      if (d < bestDist) {
        bestDist = d;
        bestEl = sheet;
        bestRect = rect;
      }
    });

    if (!bestEl || !bestRect) return null;
    const el: HTMLElement = bestEl;
    const r: DOMRect = bestRect;
    return {
      el,
      pageId: el.dataset.pageId ?? null,
      relX: (clientX - r.left) / r.width,
      relY: (clientY - r.top) / r.height,
    };
  };

  const applyAnchoredZoomChange = (mutate: () => void, resetScrollX = false) => {
    const vp = viewportRef;
    if (!vp) {
      batch(mutate);
      return;
    }
    const vpRect = vp.getBoundingClientRect();
    const cx = vpRect.left + vpRect.width / 2;
    const cy = vpRect.top + vpRect.height / 2;
    const anchor = findViewportSheetAnchor(cx, cy);
    ignoreScrollSyncUntil = performance.now() + 260;
    batch(mutate);
    if (anchor && anchor.el.isConnected) {
      const newRect = anchor.el.getBoundingClientRect();
      const newX = newRect.left + anchor.relX * newRect.width;
      const newY = newRect.top + anchor.relY * newRect.height;
      vp.scrollTop += newY - cy;
      if (resetScrollX) {
        vp.scrollLeft = 0;
      } else {
        vp.scrollLeft += newX - cx;
      }
    } else if (resetScrollX) {
      vp.scrollLeft = 0;
    }
  };

  const toggleFitToWidth = () => {
    if (isInfiniteMode() || isPresenting()) return;
    const next = !fitToWidth();
    applyAnchoredZoomChange(() => {
      setFitToWidth(next);
      if (!next) {
        setZoom(1);
      }
    }, next);
  };

  const stepPagesZoom = (delta: number) => {
    const vp = viewportRef;
    const centerAnchor = vp
      ? findViewportSheetAnchor(
          vp.getBoundingClientRect().left + vp.clientWidth / 2,
          vp.getBoundingClientRect().top + vp.clientHeight / 2
        )
      : null;
    const baseZ =
      fitToWidth() && !isPresenting()
        ? getEquivalentManualZoom(centerAnchor?.pageId ?? page()?.id)
        : zoom();
    const nextZoom = Math.max(
      MIN_ZOOM,
      Math.min(MAX_ZOOM, Math.round((baseZ + delta) * 100) / 100)
    );
    applyAnchoredZoomChange(() => {
      if (fitToWidth() && !isPresenting()) {
        setFitToWidth(false);
      }
      setZoom(nextZoom);
    });
  };

  const resetPagesZoom = () => {
    applyAnchoredZoomChange(() => {
      if (fitToWidth() && !isPresenting()) {
        setFitToWidth(false);
      }
      setZoom(1);
    }, true);
  };

  // Explicit stage width avoids WebKit's stale nested `width: max-content` calculation
  // inside flex-column scroll containers when zooming in dynamically.
  const stageContentWidth = createMemo(() => {
    const padX = isPresenting() ? 28 : 48;
    const list = isPresenting() ? (page() ? [page()!] : []) : pages();
    let maxSheetW = 0;
    for (const p of list) {
      const scale = getScaleForPageSize(p.width, p.height);
      const w = Math.max(120, Math.round(p.width * scale));
      if (w > maxSheetW) maxSheetW = w;
    }
    return maxSheetW > 0 ? maxSheetW + padX : 0;
  });

  const stageContentWidthCss = createMemo(() => {
    const w = stageContentWidth();
    return w > 0 ? `max(100%, ${w}px)` : '100%';
  });

  const resolvedPaperBg = createMemo(() =>
    resolvePaperBackgroundColor(paperConfig(), props.store.theme())
  );

  const paperIsDark = createMemo(() =>
    isPaperDark(paperConfig(), props.store.theme())
  );

  const activeColor = createMemo(() => {
    const ed = editingText();
    if (ed) return ed.item.color;
    if (tool() === 'highlighter') return highlighterColor();
    if (tool() === 'laser') return laserColor();
    return penColor();
  });

  const activeSlotIndex = createMemo(() => {
    if (tool() === 'highlighter') return highlighterColorIndex();
    if (tool() === 'laser') return laserColorIndex();
    const ed = editingText();
    if (!ed) return penColorIndex();
    const edColor = ed.item.color.toLowerCase();
    const pal = penPalette();
    if (pal[penColorIndex()]?.toLowerCase() === edColor) {
      return penColorIndex();
    }
    const matchIdx = pal.findIndex((c) => c.toLowerCase() === edColor);
    return matchIdx >= 0 ? matchIdx : penColorIndex();
  });

  const isEditingUnlistedTextColor = createMemo(() => {
    if (tool() === 'highlighter' || tool() === 'laser') return false;
    const ed = editingText();
    if (!ed) return false;
    const edColor = ed.item.color.toLowerCase();
    return !penPalette().some((c) => c.toLowerCase() === edColor);
  });

  const selectColorSlot = (index: number) => {
    if (tool() === 'highlighter') {
      setHighlighterColorIndex(index);
    } else if (tool() === 'laser') {
      setLaserColorIndex(index);
    } else {
      setPenColorIndex(index);
      const chosen = penPalette()[index] ?? DEFAULT_PEN_COLORS[0].value;
      const ed = editingText();
      if (ed) {
        setEditingText({ pageId: ed.pageId, item: { ...ed.item, color: chosen } });
      }
    }
  };

  const replaceSelectedColorFromPicker = (hex: string) => {
    const normalized = hex.toLowerCase();
    if (tool() === 'highlighter') {
      const idx = highlighterColorIndex();
      setHighlighterPalette((prev) =>
        prev.map((c, i) => (i === idx ? normalized : c))
      );
    } else if (tool() === 'laser') {
      const idx = laserColorIndex();
      setLaserPalette((prev) =>
        prev.map((c, i) => (i === idx ? normalized : c))
      );
    } else {
      const idx = activeSlotIndex();
      setPenColorIndex(idx);
      setPenPalette((prev) =>
        prev.map((c, i) => (i === idx ? normalized : c))
      );
      const ed = editingText();
      if (ed) {
        setEditingText({ pageId: ed.pageId, item: { ...ed.item, color: normalized } });
      }
    }
  };

  const selectedSlotDefault = createMemo(() => {
    const idx = activeSlotIndex();
    if (tool() === 'highlighter') {
      return DEFAULT_HIGHLIGHTER_COLORS[idx] ?? DEFAULT_HIGHLIGHTER_COLORS[0];
    }
    if (tool() === 'laser') {
      return DEFAULT_LASER_COLORS[idx] ?? DEFAULT_LASER_COLORS[0];
    }
    return DEFAULT_PEN_COLORS[idx] ?? DEFAULT_PEN_COLORS[0];
  });

  const canResetSelectedColor = createMemo(() => {
    const idx = activeSlotIndex();
    const currentVal =
      tool() === 'highlighter'
        ? highlighterPalette()[idx]
        : tool() === 'laser'
          ? laserPalette()[idx]
          : penPalette()[idx];
    const defVal = selectedSlotDefault().value;
    return currentVal?.toLowerCase() !== defVal.toLowerCase();
  });

  const resetSelectedColorSlot = () => {
    const idx = activeSlotIndex();
    const defVal = selectedSlotDefault().value;
    if (tool() === 'highlighter') {
      setHighlighterPalette((prev) =>
        prev.map((c, i) => (i === idx ? defVal : c))
      );
    } else if (tool() === 'laser') {
      setLaserPalette((prev) =>
        prev.map((c, i) => (i === idx ? defVal : c))
      );
    } else {
      setPenColorIndex(idx);
      setPenPalette((prev) =>
        prev.map((c, i) => (i === idx ? defVal : c))
      );
      const ed = editingText();
      if (ed) {
        setEditingText({ pageId: ed.pageId, item: { ...ed.item, color: defVal } });
      }
    }
  };

  const activeWidth = createMemo(() => {
    if (tool() === 'highlighter') return highlighterWidth();
    if (tool() === 'eraser') return eraserSize();
    if (tool() === 'laser') return laserSize();
    if (tool() === 'text' || tool() === 'scribble') {
      return editingText()?.item.fontSize ?? textFontSize();
    }
    if (tool() === 'pen') return penWidth();
    return shapeWidth();
  });

  const setActiveWidth = (w: number) => {
    if (tool() === 'highlighter') {
      setHighlighterWidth(w);
    } else if (tool() === 'eraser') {
      setEraserSize(w);
    } else if (tool() === 'laser') {
      setLaserSize(w);
    } else if (tool() === 'text' || tool() === 'scribble') {
      setTextFontSize(w);
      const ed = editingText();
      if (ed) {
        setEditingText({ pageId: ed.pageId, item: { ...ed.item, fontSize: w } });
      }
    } else if (tool() === 'pen') {
      setCurrentPenWidth(w);
    } else {
      setShapeWidth(w);
    }
  };

  const activeSizePresets = createMemo(() =>
    tool() === 'pen'
      ? penStyleConfig().sizePresets
      : tool() === 'laser'
        ? LASER_SIZE_PRESETS
        : SHAPE_SIZES
  );

  const resolvedPenPreviewColor = createMemo(() =>
    penColor() === 'auto'
      ? props.store.theme() === 'dark'
        ? '#f1f5f9'
        : '#1e293b'
      : penColor()
  );

  const blurActiveTextInput = () => {
    const active = document.activeElement;
    if (
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLInputElement
    ) {
      active.blur();
    }
  };

  const commitEditingText = () => {
    const current = editingText();
    if (!current) return;
    blurActiveTextInput();
    setEditingText(null);
    props.store.upsertCanvasText(current.item, current.pageId);
  };

  const exitScribbleMode = (targetTool?: DrawingTool) => {
    if (editingText()) {
      commitEditingText();
    } else {
      blurActiveTextInput();
    }
    const next =
      targetTool && targetTool !== 'scribble'
        ? targetTool
        : lastNonScribbleTool !== 'scribble'
          ? lastNonScribbleTool
          : 'pen';
    setTool(next);
  };

  const registerPageElement = (pageId: string, el: HTMLDivElement | null) => {
    if (el) pageElements.set(pageId, el);
    else pageElements.delete(pageId);
  };

  const registerTouchAbort = (pageId: string, fn: (() => void) | null) => {
    if (fn) touchAbortCallbacks.set(pageId, fn);
    else touchAbortCallbacks.delete(pageId);
  };

  const abortAllTouchStrokes = () => {
    for (const fn of touchAbortCallbacks.values()) {
      fn();
    }
  };

  const scrollToPage = (pageId: string, behavior: ScrollBehavior = 'smooth') => {
    ignoreScrollSyncUntil = performance.now() + 650;
    requestAnimationFrame(() => {
      const el = pageElements.get(pageId);
      if (el) {
        el.scrollIntoView({ behavior, block: 'start' });
      }
    });
  };

  const handleViewportScroll = () => {
    if (isPresenting()) return;
    if (performance.now() < ignoreScrollSyncUntil) return;
    if (scrollRafId !== null) return;
    scrollRafId = requestAnimationFrame(() => {
      scrollRafId = null;
      const vp = viewportRef;
      if (!vp) return;
      const vpRect = vp.getBoundingClientRect();
      const anchorY = vpRect.top + vpRect.height * 0.35;

      let bestId: string | null = null;
      let bestDist = Infinity;

      for (const id of pageIds()) {
        const el = pageElements.get(id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        // If anchorY is inside the page, distance is 0 (prefer this page immediately)
        let dist: number;
        if (anchorY >= rect.top && anchorY <= rect.bottom) {
          dist = 0;
        } else {
          dist = Math.min(Math.abs(rect.top - anchorY), Math.abs(rect.bottom - anchorY));
        }
        if (dist < bestDist) {
          bestDist = dist;
          bestId = id;
        }
      }

      if (bestId && bestId !== page()?.id) {
        props.store.setActivePage(bestId);
      }
    });
  };

  // Close overlays when switching notes
  {
    let prevNoteId: string | null = null;
    createEffect(() => {
      const id = props.store.activeNoteId();
      if (prevNoteId !== null && prevNoteId !== id) {
        setEditingText(null);
        setSelectedImage(null);
        setLassoSelection(null);
        setPdfLassoSelection(null);
        setOverviewOpen(false);
        setSizeMenuOpen(false);
        setPaperMenuOpen(false);
        setPenMenuOpen(false);
        setLassoMenuOpen(false);
        setShapeMenuOpen(false);
        setLaserMenuOpen(false);
        setMoreToolsMenuOpen(false);
        setRulerActiveEdge(null);
      }
      prevNoteId = id;
    });
  }

  // Enter / exit Presentation Mode transitions (clean single-page fit + restore on exit)
  {
    let wasPresenting = false;
    createEffect(() => {
      const presenting = isPresenting();
      if (presenting && !wasPresenting) {
        if (editingText()) commitEditingText();
        setSelectedImage(null);
        setLassoSelection(null);
        setPdfLassoSelection(null);
        setSelectedOcclusion(null);
        setOverviewOpen(false);
        setSizeMenuOpen(false);
        setPaperMenuOpen(false);
        setPenMenuOpen(false);
        setLassoMenuOpen(false);
        setShapeMenuOpen(false);
        setLaserMenuOpen(false);
        setMoreToolsMenuOpen(false);
        setPresentHudHidden(false);
        zoomBeforePresentation = zoom();
        fitToWidthBeforePresentation = fitToWidth();
        setZoom(1);
        if (
          tool() !== 'laser' &&
          tool() !== 'pen' &&
          tool() !== 'highlighter' &&
          tool() !== 'eraser'
        ) {
          setTool('laser');
        }
        if (viewportRef) {
          viewportRef.scrollTop = 0;
          viewportRef.scrollLeft = 0;
        }
      } else if (!presenting && wasPresenting) {
        setPresentHudHidden(false);
        batch(() => {
          setFitToWidth(fitToWidthBeforePresentation);
          setZoom(zoomBeforePresentation);
        });
        const currId = page()?.id;
        if (currId && !isInfiniteMode()) {
          requestAnimationFrame(() => scrollToPage(currId, 'auto'));
        }
      }
      wasPresenting = presenting;
    });
  }

  // Release detached continuous-viewport refs immediately when entering Infinite mode
  createEffect(() => {
    if (isInfiniteMode()) {
      viewportRef = undefined;
      scrollContentRef = undefined;
      zoomStageRef = undefined;
      setViewportEl(undefined);
    }
  });

  // Observe continuous viewport width & height (remount-safe when toggling infinite <-> pages)
  createEffect(() => {
    const el = viewportEl();
    if (!el) return;
    if (el.clientWidth > 0) setViewportWidth(el.clientWidth);
    if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setViewportWidth(entry.contentRect.width);
        }
        if (entry.contentRect.height > 0) {
          setViewportHeight(entry.contentRect.height);
        }
      }
    });
    ro.observe(el);
    onCleanup(() => ro.disconnect());
  });

  // Unified iPad / Touch Gesture Controller on .canvas-viewport (remount-safe):
  // - 1-Finger Scroll (in Nur-Stift-Modus / Select / Außenrand) with 120Hz-normalized momentum
  // - Smart Palm Rejection: tracks resting palms by touch.identifier + contact radius + active pen,
  //   with automatic micro-drift snap-back if a palm lands right before Apple Pencil touches down
  // - Instant 2-Finger Pinch-to-Zoom + simultaneous Pan (zero deadzone, locked scroll dimensions
  //   during pinch so Safari never clamps scrollLeft/scrollTop, sub-pixel re-anchor on release)
  // - Trackpad / Ctrl+Wheel zoom anchored to cursor
  createEffect(() => {
    const vp = viewportEl();
    if (!vp) return;

    interface SheetAnchor {
      el: HTMLElement;
      pageId: string | null;
      relX: number;
      relY: number;
    }

    interface OneFingerPan {
      touchId: number;
      engaged: boolean;
      startX: number;
      startY: number;
      lastX: number;
      lastY: number;
      startScrollLeft: number;
      startScrollTop: number;
      scrollLeftFloat: number;
      scrollTopFloat: number;
      startTime: number;
      lastMoveTs: number;
      velX: number;
      velY: number;
      threshold: number;
      axis: ScrollAxisState | null;
    }

    interface PinchGesture {
      touchIdA: number;
      touchIdB: number;
      startDist: number;
      startZoom: number;
      startMidX: number;
      startMidY: number;
      startScrollLeft: number;
      startScrollTop: number;
      lastMidX: number;
      lastMidY: number;
      targetZoom: number;
      didZoom: boolean;
      anchor: SheetAnchor | null;
    }

    const ignoredPalmTouchIds = new Set<number>();
    const activeNonStylusTouchIds = new Set<number>();
    let waitForAllFingersUp = false;
    let oneFingerPan: OneFingerPan | null = null;
    let pinch: PinchGesture | null = null;

    let momentumRafId: number | null = null;
    let momentumVx = 0;
    let momentumVy = 0;
    let momentumLastTs = 0;
    let momentumScrollLeft = 0;
    let momentumScrollTop = 0;

    const stopMomentum = () => {
      if (momentumRafId !== null) {
        cancelAnimationFrame(momentumRafId);
        momentumRafId = null;
      }
      momentumVx = 0;
      momentumVy = 0;
    };

    const startMomentum = (vx: number, vy: number) => {
      stopMomentum();
      if (!scrollMomentum()) return;
      if (Math.hypot(vx, vy) < 1.2) return;
      momentumVx = Math.max(-56, Math.min(56, vx));
      momentumVy = Math.max(-56, Math.min(56, vy));
      momentumLastTs = performance.now();
      momentumScrollLeft = vp.scrollLeft;
      momentumScrollTop = vp.scrollTop;

      const step = (now: number) => {
        momentumRafId = null;
        if (isAnyPenStrokeActive() || pinch || oneFingerPan) {
          stopMomentum();
          return;
        }
        const dtMs = Math.max(4, Math.min(48, now - momentumLastTs));
        momentumLastTs = now;
        const frames = dtMs / 16.67;

        const maxScrollLeft = Math.max(0, vp.scrollWidth - vp.clientWidth);
        const maxScrollTop = Math.max(0, vp.scrollHeight - vp.clientHeight);
        momentumScrollLeft = Math.max(
          0,
          Math.min(maxScrollLeft, momentumScrollLeft - momentumVx * frames)
        );
        momentumScrollTop = Math.max(
          0,
          Math.min(maxScrollTop, momentumScrollTop - momentumVy * frames)
        );
        vp.scrollLeft = momentumScrollLeft;
        vp.scrollTop = momentumScrollTop;

        const decay = Math.pow(0.942, frames);
        momentumVx *= decay;
        momentumVy *= decay;

        if (Math.hypot(momentumVx, momentumVy) >= 0.35) {
          momentumRafId = requestAnimationFrame(step);
        } else {
          stopMomentum();
        }
      };
      momentumRafId = requestAnimationFrame(step);
    };

    const getTargetElement = (target: EventTarget | null): Element | null => {
      if (target instanceof Element) return target;
      if (target instanceof Node) return target.parentElement;
      return null;
    };

    const isInteractiveTarget = (target: EventTarget | null): boolean => {
      const el = getTargetElement(target);
      if (!el) return false;
      return Boolean(
        el.closest(
          'button, input, select, textarea, label, a, summary, [role="button"], [role="tab"], .canvas-text-overlay, .canvas-image-selection, .canvas-lasso-selection, .pdf-text-span, .pdf-selection-copy-btn, .canvas-pdf-lasso-selection, .canvas-occlusion-box, .canvas-occlusion-bar, .occ-practice-peek-btn, .occ-practice-grade-btn, .occ-practice-corner-controls, .canvas-ruler, .paper-popover, .present-hud, .present-reveal-trigger'
        )
      );
    };

    const canOneFingerScrollTarget = (target: EventTarget | null): boolean => {
      if (isInteractiveTarget(target)) return false;
      const onCanvas = Boolean(
        getTargetElement(target)?.closest('.drawing-canvas, .canvas-occ-practice-canvas')
      );
      if (!onCanvas) return true;
      if (stylusOnly()) return oneFingerScroll();
      return tool() === 'select';
    };

    const findAnchorSheet = (clientX: number, clientY: number): SheetAnchor | null => {
      const sheets = vp.querySelectorAll<HTMLElement>('.canvas-sheet');
      let bestEl: HTMLElement | null = null;
      let bestDist = Infinity;
      let bestRect: DOMRect | null = null;

      sheets.forEach((sheet) => {
        const rect = sheet.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const clampedX = Math.max(rect.left, Math.min(rect.right, clientX));
        const clampedY = Math.max(rect.top, Math.min(rect.bottom, clientY));
        const d = Math.hypot(clientX - clampedX, clientY - clampedY);
        if (d < bestDist) {
          bestDist = d;
          bestEl = sheet;
          bestRect = rect;
        }
      });

      if (!bestEl || !bestRect) return null;
      const el: HTMLElement = bestEl;
      const r: DOMRect = bestRect;
      return {
        el,
        pageId: el.dataset.pageId ?? null,
        relX: (clientX - r.left) / r.width,
        relY: (clientY - r.top) / r.height,
      };
    };

    const unlockScrollContentSize = () => {
      if (scrollContentRef) {
        scrollContentRef.style.minWidth = '';
        scrollContentRef.style.minHeight = '';
      }
    };

    const beginPinch = (t0: Touch, t1: Touch) => {
      oneFingerPan = null;
      waitForAllFingersUp = false;
      stopMomentum();
      abortAllTouchStrokes();

      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      const anchor = findAnchorSheet(midX, midY);
      const currZoom =
        fitToWidth() && !isPresenting()
          ? getEquivalentManualZoom(anchor?.pageId ?? page()?.id)
          : zoom();
      setLivePinchStartZoom(currZoom);

      // Lock scrollable box dimensions during pinch so zooming out NEVER causes Safari
      // to clamp vp.scrollLeft / vp.scrollTop mid-gesture!
      if (scrollContentRef) {
        scrollContentRef.style.minWidth = `${vp.scrollWidth}px`;
        scrollContentRef.style.minHeight = `${vp.scrollHeight}px`;
      }

      pinch = {
        touchIdA: t0.identifier,
        touchIdB: t1.identifier,
        startDist: dist,
        startZoom: currZoom,
        startMidX: midX,
        startMidY: midY,
        startScrollLeft: vp.scrollLeft,
        startScrollTop: vp.scrollTop,
        lastMidX: midX,
        lastMidY: midY,
        targetZoom: currZoom,
        didZoom: false,
        anchor,
      };
    };

    const finishPinch = (commit: boolean) => {
      const g = pinch;
      pinch = null;
      if (!g) return;

      if (zoomStageRef) {
        zoomStageRef.style.transform = '';
      }
      unlockScrollContentSize();
      setLiveZoomPreview(null);
      setLivePinchStartZoom(null);

      if (!commit) return;

      if (g.didZoom) {
        const committedZoom = Math.max(
          MIN_ZOOM,
          Math.min(MAX_ZOOM, Math.round(g.targetZoom * 100) / 100)
        );
        ignoreScrollSyncUntil = performance.now() + 260;
        batch(() => {
          if (fitToWidth() && !isPresenting()) {
            setFitToWidth(false);
          }
          setZoom(committedZoom);
        });
      }

      // Re-anchor scroll synchronously so the pinched spot stays pinned under the fingers
      if (g.anchor && g.anchor.el.isConnected) {
        const newRect = g.anchor.el.getBoundingClientRect();
        const newPointX = newRect.left + g.anchor.relX * newRect.width;
        const newPointY = newRect.top + g.anchor.relY * newRect.height;
        vp.scrollLeft += newPointX - g.lastMidX;
        vp.scrollTop += newPointY - g.lastMidY;
      }
    };

    const handlePenContact = () => {
      markGlobalPenActivity();
      stopMomentum();

      // Any non-stylus finger/palm currently resting on the glass is a resting palm:
      // ignore it until that specific touch lifts so shifting the hand between words never scrolls!
      for (const id of activeNonStylusTouchIds) {
        ignoredPalmTouchIds.add(id);
      }

      if (pinch) {
        finishPinch(false);
      }

      if (oneFingerPan) {
        const pan = oneFingerPan;
        oneFingerPan = null;
        const profile = palmProfile();
        // If a resting palm nudged scroll right before Apple Pencil landed, gently snap it back
        if (pan.engaged && performance.now() - pan.startTime < profile.snapWindowMs) {
          const drift = Math.hypot(
            vp.scrollLeft - pan.startScrollLeft,
            vp.scrollTop - pan.startScrollTop
          );
          if (drift < profile.snapMaxPx) {
            vp.scrollLeft = pan.startScrollLeft;
            vp.scrollTop = pan.startScrollTop;
          }
        }
      }
    };

    penContactNotifier = handlePenContact;

    const hasStylusTouch = (e: TouchEvent): boolean => {
      const all = Array.from(e.touches) as AppleTouch[];
      const changed = Array.from(e.changedTouches) as AppleTouch[];
      return (
        all.some((t) => t.touchType === 'stylus') ||
        changed.some((t) => t.touchType === 'stylus')
      );
    };

    const getCleanFingerTouches = (list: TouchList): AppleTouch[] => {
      const result: AppleTouch[] = [];
      for (let i = 0; i < list.length; i++) {
        const t = list[i] as AppleTouch;
        if (t.touchType === 'stylus') continue;
        if (ignoredPalmTouchIds.has(t.identifier)) continue;
        result.push(t);
      }
      return result;
    };

    const findTouchById = (list: TouchList, id: number): AppleTouch | null => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === id) return list[i] as AppleTouch;
      }
      return null;
    };

    const handleTouchStart = (e: TouchEvent) => {
      stopMomentum();
      const profile = palmProfile();

      for (let i = 0; i < e.changedTouches.length; i++) {
        const ct = e.changedTouches[i] as AppleTouch;
        if (ct.touchType !== 'stylus') {
          activeNonStylusTouchIds.add(ct.identifier);
          if (isAnyPenStrokeActive() || isHardPalmTouch(ct, profile)) {
            ignoredPalmTouchIds.add(ct.identifier);
          }
        }
      }

      if (hasStylusTouch(e)) {
        handlePenContact();
        if (!isInteractiveTarget(e.target)) {
          e.preventDefault();
        }
        return;
      }

      const fingerTouches = getCleanFingerTouches(e.touches);

      // 2 clean fingers -> instant Pinch-to-Zoom + simultaneous Pan (or pure 2-finger pan if zoom disabled)
      if (fingerTouches.length >= 2 && !isAnyPenStrokeActive()) {
        e.preventDefault();
        beginPinch(fingerTouches[0], fingerTouches[1]);
        return;
      }

      // 1 clean finger -> smooth 1-finger scroll (when in Nur-Stift-Modus, Select, or outside canvas)
      if (
        fingerTouches.length === 1 &&
        !isAnyPenStrokeActive() &&
        !waitForAllFingersUp &&
        !pinch
      ) {
        const t = fingerTouches[0];
        const onCanvas = Boolean(
          getTargetElement(e.target)?.closest('.drawing-canvas, .canvas-occ-practice-canvas')
        );
        const isDrawingTool =
          tool() !== 'text' && tool() !== 'scribble' && tool() !== 'select';

        if (canOneFingerScrollTarget(e.target)) {
          const penJustUsed = Date.now() - getLastGlobalPenTimestamp() < 350;
          const now = performance.now();
          oneFingerPan = {
            touchId: t.identifier,
            engaged: false,
            startX: t.clientX,
            startY: t.clientY,
            lastX: t.clientX,
            lastY: t.clientY,
            startScrollLeft: vp.scrollLeft,
            startScrollTop: vp.scrollTop,
            scrollLeftFloat: vp.scrollLeft,
            scrollTopFloat: vp.scrollTop,
            startTime: now,
            lastMoveTs: now,
            velX: 0,
            velY: 0,
            threshold: getOneFingerPanThreshold(t, profile, penJustUsed),
            axis: null,
          };

          // Prevent Safari Scribble / selection magnifier on drawing canvas while allowing native
          // taps on text/select/headers/buttons
          if (onCanvas && isDrawingTool) {
            e.preventDefault();
          }
          return;
        }

        // Finger-drawing mode (Nur Stift AUS) on drawing canvas: block Safari scroll/bounce
        if (onCanvas && isDrawingTool) {
          e.preventDefault();
        }
        return;
      }

      // Ignored resting palm(s) or touches while pen is active: block Safari native scroll/bounce
      if (e.touches.length > 0 && !isInteractiveTarget(e.target)) {
        e.preventDefault();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (hasStylusTouch(e)) {
        handlePenContact();
        if (!isInteractiveTarget(e.target)) {
          e.preventDefault();
        }
        return;
      }

      // Only reject a pending 1-finger touch if it spreads into a genuinely massive palm/wrist
      // (thumbs and angled fingers flattening during a sideways swipe stay active)
      if (oneFingerPan && !oneFingerPan.engaged) {
        const t = findTouchById(e.touches, oneFingerPan.touchId);
        if (t && isHardPalmGrowTouch(t, palmProfile())) {
          ignoredPalmTouchIds.add(t.identifier);
          oneFingerPan = null;
        }
      }

      const fingerTouches = getCleanFingerTouches(e.touches);

      // Active 2-finger Pinch-to-Zoom + Pan
      if ((pinch || fingerTouches.length >= 2) && !isAnyPenStrokeActive()) {
        e.preventDefault();
        abortAllTouchStrokes();

        if (!pinch) {
          if (fingerTouches.length < 2) return;
          beginPinch(fingerTouches[0], fingerTouches[1]);
        }

        const g = pinch!;
        const t0 = findTouchById(e.touches, g.touchIdA) ?? fingerTouches[0];
        const t1 = findTouchById(e.touches, g.touchIdB) ?? fingerTouches[1];
        if (!t0 || !t1 || !zoomStageRef) return;

        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;

        if (!pinchZoomEnabled()) {
          const dx = midX - g.lastMidX;
          const dy = midY - g.lastMidY;
          g.lastMidX = midX;
          g.lastMidY = midY;
          vp.scrollLeft -= dx;
          vp.scrollTop -= dy;
          return;
        }

        const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const distRatio = dist / g.startDist;
        if (Math.abs(distRatio - 1) >= 0.02) {
          g.didZoom = true;
        }

        const nextZoom = Math.max(
          MIN_ZOOM,
          Math.min(MAX_ZOOM, g.startZoom * distRatio)
        );
        g.targetZoom = nextZoom;
        g.lastMidX = midX;
        g.lastMidY = midY;

        const s = nextZoom / g.startZoom;
        const vpRect = vp.getBoundingClientRect();
        const v0x = g.startMidX - vpRect.left;
        const v0y = g.startMidY - vpRect.top;
        const vx = midX - vpRect.left;
        const vy = midY - vpRect.top;
        const c0x = g.startScrollLeft + v0x;
        const c0y = g.startScrollTop + v0y;

        // Read live scrollLeft/scrollTop (frozen by locked minWidth/minHeight) for 1:1 tracking
        const tx = vp.scrollLeft + vx - c0x * s;
        const ty = vp.scrollTop + vy - c0y * s;

        zoomStageRef.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${s})`;
        setLiveZoomPreview(nextZoom);
        return;
      }

      // Active 1-finger Pan / Scroll (with directional stabilization & thumb-arc tolerance)
      if (oneFingerPan && !isAnyPenStrokeActive() && !waitForAllFingersUp) {
        const t = findTouchById(e.touches, oneFingerPan.touchId);
        if (!t) return;

        const now = performance.now();
        if (!oneFingerPan.engaged) {
          const totalDx = t.clientX - oneFingerPan.startX;
          const totalDy = t.clientY - oneFingerPan.startY;
          const moved = Math.hypot(totalDx, totalDy);
          if (moved < oneFingerPan.threshold) {
            oneFingerPan.lastMoveTs = now;
            if (e.cancelable) e.preventDefault();
            return;
          }
          oneFingerPan.engaged = true;
          const canScrollX =
            vp.scrollWidth > vp.clientWidth + 2 || stageContentWidth() > vp.clientWidth + 2;
          const canScrollY = vp.scrollHeight > vp.clientHeight + 2;
          oneFingerPan.axis = createScrollAxisState(
            oneFingerPan.startX,
            oneFingerPan.startY,
            t.clientX,
            t.clientY,
            canScrollX,
            canScrollY
          );
          oneFingerPan.scrollLeftFloat = vp.scrollLeft;
          oneFingerPan.scrollTopFloat = vp.scrollTop;
          const excessRatio = moved > 0 ? Math.max(0, (moved - oneFingerPan.threshold) / moved) : 0;
          oneFingerPan.lastX = t.clientX - totalDx * excessRatio;
          oneFingerPan.lastY = t.clientY - totalDy * excessRatio;
        }

        if (e.cancelable) e.preventDefault();

        const rawDx = t.clientX - oneFingerPan.lastX;
        const rawDy = t.clientY - oneFingerPan.lastY;
        const dtMs = Math.max(4, Math.min(48, now - oneFingerPan.lastMoveTs));
        oneFingerPan.lastX = t.clientX;
        oneFingerPan.lastY = t.clientY;
        oneFingerPan.lastMoveTs = now;

        const { appliedDx, appliedDy } = oneFingerPan.axis
          ? filterScrollDelta(oneFingerPan.axis, rawDx, rawDy, t.clientX, t.clientY)
          : { appliedDx: rawDx, appliedDy: rawDy };

        const maxScrollLeft = Math.max(0, vp.scrollWidth - vp.clientWidth);
        const maxScrollTop = Math.max(0, vp.scrollHeight - vp.clientHeight);
        oneFingerPan.scrollLeftFloat = Math.max(
          0,
          Math.min(maxScrollLeft, oneFingerPan.scrollLeftFloat - appliedDx)
        );
        oneFingerPan.scrollTopFloat = Math.max(
          0,
          Math.min(maxScrollTop, oneFingerPan.scrollTopFloat - appliedDy)
        );
        vp.scrollLeft = oneFingerPan.scrollLeftFloat;
        vp.scrollTop = oneFingerPan.scrollTopFloat;

        const norm = 16.67 / dtMs;
        oneFingerPan.velX =
          oneFingerPan.axis?.lock === 'y'
            ? 0
            : oneFingerPan.velX * 0.35 + appliedDx * norm * 0.65;
        oneFingerPan.velY =
          oneFingerPan.axis?.lock === 'x'
            ? 0
            : oneFingerPan.velY * 0.35 + appliedDy * norm * 0.65;
        return;
      }

      // Block Safari native scroll/bounce for ignored resting palms or finger-drawing canvas
      if (!isInteractiveTarget(e.target)) {
        const onCanvas = Boolean(
          getTargetElement(e.target)?.closest('.drawing-canvas, .canvas-occ-practice-canvas')
        );
        const isDrawingTool =
          tool() !== 'text' && tool() !== 'scribble' && tool() !== 'select';
        if ((onCanvas && isDrawingTool) || stylusOnly() || isAnyPenStrokeActive()) {
          if (e.cancelable) e.preventDefault();
        }
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const id = e.changedTouches[i].identifier;
        ignoredPalmTouchIds.delete(id);
        activeNonStylusTouchIds.delete(id);
      }

      if (pinch) {
        const stillA = Boolean(findTouchById(e.touches, pinch.touchIdA));
        const stillB = Boolean(findTouchById(e.touches, pinch.touchIdB));
        if (!stillA || !stillB) {
          finishPinch(true);
          if (e.touches.length > 0) {
            // Avoid accidental scroll yank from the second finger lifting 20-50ms later
            waitForAllFingersUp = true;
          }
        }
      }

      if (oneFingerPan && !findTouchById(e.touches, oneFingerPan.touchId)) {
        const pan = oneFingerPan;
        oneFingerPan = null;
        if (
          e.type !== 'touchcancel' &&
          pan.engaged &&
          !isAnyPenStrokeActive() &&
          performance.now() - pan.lastMoveTs < 95
        ) {
          const { vx, vy } = stabilizeReleaseVelocity(pan.velX, pan.velY, pan.axis);
          startMomentum(vx, vy);
        }
      }

      if (e.touches.length === 0) {
        ignoredPalmTouchIds.clear();
        activeNonStylusTouchIds.clear();
        waitForAllFingersUp = false;
      }
    };

    // Prevent Safari's native page-level pinch gesture from zooming browser chrome
    const handleSafariGesture = (e: Event) => {
      e.preventDefault();
    };

    // Smooth Trackpad / Ctrl+Wheel pinch-to-zoom anchored at cursor
    const handleWheelZoom = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (e.deltaY === 0) return;
      stopMomentum();

      const anchor = findAnchorSheet(e.clientX, e.clientY);
      const currentZoom =
        fitToWidth() && !isPresenting()
          ? getEquivalentManualZoom(anchor?.pageId ?? page()?.id)
          : zoom();
      const factor = Math.exp(-e.deltaY * 0.0045);
      const nextZoom = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, Math.round(currentZoom * factor * 100) / 100)
      );
      if (!fitToWidth() && nextZoom === zoom()) return;

      ignoreScrollSyncUntil = performance.now() + 180;
      batch(() => {
        if (fitToWidth() && !isPresenting()) {
          setFitToWidth(false);
        }
        setZoom(nextZoom);
      });

      if (anchor && anchor.el.isConnected) {
        const newRect = anchor.el.getBoundingClientRect();
        const newX = newRect.left + anchor.relX * newRect.width;
        const newY = newRect.top + anchor.relY * newRect.height;
        vp.scrollLeft += newX - e.clientX;
        vp.scrollTop += newY - e.clientY;
      }
    };

    vp.addEventListener('touchstart', handleTouchStart, { passive: false });
    vp.addEventListener('touchmove', handleTouchMove, { passive: false });
    vp.addEventListener('touchend', handleTouchEnd, { passive: true });
    vp.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    vp.addEventListener('gesturestart', handleSafariGesture, { passive: false });
    vp.addEventListener('gesturechange', handleSafariGesture, { passive: false });
    vp.addEventListener('wheel', handleWheelZoom, { passive: false });

    onCleanup(() => {
      penContactNotifier = null;
      stopMomentum();
      if (zoomStageRef) zoomStageRef.style.transform = '';
      unlockScrollContentSize();
      vp.removeEventListener('touchstart', handleTouchStart);
      vp.removeEventListener('touchmove', handleTouchMove);
      vp.removeEventListener('touchend', handleTouchEnd);
      vp.removeEventListener('touchcancel', handleTouchEnd);
      vp.removeEventListener('gesturestart', handleSafariGesture);
      vp.removeEventListener('gesturechange', handleSafariGesture);
      vp.removeEventListener('wheel', handleWheelZoom);
    });
  });

  const importImagesToPage = async (
    targetPageId: string,
    files: File[],
    dropLogicalPoint?: { x: number; y: number }
  ) => {
    const targetPage = pages().find((p) => p.id === targetPageId);
    if (!targetPage || files.length === 0) return;

    if (editingText()) commitEditingText();
    props.store.setActivePage(targetPageId);

    const importedItems: CanvasImageItem[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const processed = await processImageFile(file, 1400);
        const maxInitialW = Math.min(540, Math.max(180, targetPage.width - 60));
        const maxInitialH = Math.min(520, Math.max(180, targetPage.height - 60));
        const fitScale = Math.min(
          1,
          maxInitialW / processed.width,
          maxInitialH / processed.height
        );
        const w = Math.max(64, Math.round(processed.width * fitScale));
        const h = Math.max(48, Math.round(processed.height * fitScale));

        const offset = i * 24;
        let x: number;
        let y: number;

        if (isInfiniteMode()) {
          const anchor =
            dropLogicalPoint ??
            infiniteHandle?.getViewportCenterWorld() ?? { x: 360, y: 260 };
          x = Math.round(anchor.x - w / 2 + offset);
          y = Math.round(anchor.y - h / 2 + offset);
        } else if (dropLogicalPoint) {
          x = Math.max(
            12,
            Math.min(targetPage.width - w - 12, dropLogicalPoint.x - w / 2 + offset)
          );
          y = Math.max(
            12,
            Math.min(targetPage.height - h - 12, dropLogicalPoint.y - h / 2 + offset)
          );
        } else {
          x = Math.max(12, Math.round((targetPage.width - w) / 2) + offset);
          y = Math.max(12, Math.round((targetPage.height - h) / 3) + offset);
        }

        importedItems.push({
          id: generateId(),
          src: processed.src,
          name: processed.name,
          x,
          y,
          width: w,
          height: h,
          naturalWidth: processed.width,
          naturalHeight: processed.height,
          opacity: 1,
        });
      } catch {
        props.store.showToast(`Bild „${file.name}“ konnte nicht geladen werden`);
      }
    }

    if (importedItems.length > 0) {
      props.store.addCanvasImages(importedItems, targetPageId);
      setOverviewOpen(false);
      setTool('select');
      setSelectedImage({
        pageId: targetPageId,
        imageId: importedItems[importedItems.length - 1].id,
      });
      props.store.showToast(
        importedItems.length === 1
          ? `Bild auf „${targetPage.title}“ eingefügt`
          : `${importedItems.length} Bilder auf „${targetPage.title}“ eingefügt`
      );
    }
  };

  // ==================== LASSO SELECTION ACTIONS ====================
  const getLassoTargetPage = () => {
    const sel = lassoSelection();
    if (!sel) return null;
    const targetPage = pages().find((p) => p.id === sel.pageId);
    if (!targetPage) return null;
    return { sel, page: targetPage };
  };

  const handleLassoDelete = () => {
    const ctx = getLassoTargetPage();
    if (!ctx) return;
    const count = getLassoItemCount(ctx.sel);
    const nextSnapshot = deleteLassoSelection(ctx.page, ctx.sel);
    setLassoSelection(null);
    props.store.commitCanvasSnapshot(nextSnapshot, undefined, ctx.page.id);
    props.store.showToast(`${formatLassoCountLabel(count)} gelöscht`);
  };

  const handleLassoRecolor = (color: string) => {
    const ctx = getLassoTargetPage();
    if (!ctx) return;
    const nextSnapshot = recolorLassoSelection(ctx.page, ctx.sel, color);
    props.store.commitCanvasSnapshot(nextSnapshot, undefined, ctx.page.id);
  };

  const handleLassoDuplicate = () => {
    const ctx = getLassoTargetPage();
    if (!ctx) return;
    const { snapshot, nextSelection } = duplicateLassoSelection(ctx.page, ctx.sel, {
      dx: 24,
      dy: 24,
    });
    props.store.commitCanvasSnapshot(snapshot, undefined, ctx.page.id);
    setLassoSelection(nextSelection);
    props.store.showToast(`${formatLassoCountLabel(getLassoItemCount(nextSelection))} dupliziert`);
  };

  const handleLassoCopy = () => {
    const ctx = getLassoTargetPage();
    if (!ctx) return;
    const measureCtx = document.createElement('canvas').getContext('2d');
    const data = extractLassoClipboard(ctx.page, ctx.sel, measureCtx);
    if (!data) return;
    setLassoClipboard(data);
    const plainText = extractSelectedPlainText(ctx.page, ctx.sel);
    if (plainText) {
      void copyPlainTextToClipboard(plainText);
    }
    const isOnlyBg =
      Boolean(ctx.sel.backgroundSnippet) &&
      ctx.sel.strokeIds.length === 0 &&
      ctx.sel.textIds.length === 0 &&
      ctx.sel.imageIds.length === 0;
    props.store.showToast(
      isOnlyBg
        ? 'Hintergrund-Ausschnitt kopiert — per Einfügen / Strg+V platzierbar'
        : `${formatLassoCountLabel(getLassoItemCount(ctx.sel))} kopiert`
    );
  };

  const handleStyleLassoTexts = (patch: {
    fontSizeDelta?: number;
    fontFamily?: CanvasFontFamily;
    bold?: boolean;
  }) => {
    const ctx = getLassoTargetPage();
    if (!ctx || ctx.sel.textIds.length === 0) return;
    const nextSnapshot = updateLassoTextsStyle(ctx.page, ctx.sel, patch);
    props.store.commitCanvasSnapshot(nextSnapshot, undefined, ctx.page.id);
    if (patch.fontFamily !== undefined) setTextFontFamily(patch.fontFamily);
    if (patch.bold !== undefined) setTextBold(patch.bold);
  };

  const handleLassoCut = () => {
    const ctx = getLassoTargetPage();
    if (!ctx) return;
    const count = getLassoItemCount(ctx.sel);
    const measureCtx = document.createElement('canvas').getContext('2d');
    const data = extractLassoClipboard(ctx.page, ctx.sel, measureCtx);
    if (!data) return;
    setLassoClipboard(data);
    const plainText = extractSelectedPlainText(ctx.page, ctx.sel);
    if (plainText) {
      void copyPlainTextToClipboard(plainText);
    }
    const nextSnapshot = deleteLassoSelection(ctx.page, ctx.sel);
    setLassoSelection(null);
    props.store.commitCanvasSnapshot(nextSnapshot, undefined, ctx.page.id);
    props.store.showToast(`${formatLassoCountLabel(count)} ausgeschnitten`);
  };

  const handleCopyPdfLassoText = () => {
    const pdfSel = pdfLassoSelection();
    if (!pdfSel) return;
    // Also place a faithfully sized/wrapped CanvasTextItem in lassoClipboard so Strg+V / Einfügen preserves form, size & width!
    setLassoClipboard(extractPdfLassoClipboard(pdfSel, { color: 'auto' }));
    void copyPlainTextToClipboard(pdfSel.text);
    props.store.showToast('PDF-Text kopiert (Format & Zwischenablage)');
  };

  const handleDuplicatePdfLassoAsText = () => {
    const pdfSel = pdfLassoSelection();
    const targetPage = pdfSel ? pages().find((p) => p.id === pdfSel.pageId) : undefined;
    if (!pdfSel || !targetPage) return;
    const base = pdfLassoSelectionToCanvasText(pdfSel, { color: 'auto' });
    const lifted: CanvasTextItem = {
      ...base,
      x: Math.round((base.x + 24) * 10) / 10,
      y: Math.round((base.y + 24) * 10) / 10,
    };
    setPdfLassoSelection(null);
    props.store.commitCanvasSnapshot(
      {
        strokes: targetPage.strokes,
        texts: [...targetPage.texts, lifted],
        images: targetPage.images,
      },
      undefined,
      targetPage.id
    );
    setLassoSelection({
      pageId: targetPage.id,
      strokeIds: [],
      textIds: [lifted.id],
      imageIds: [],
    });
    props.store.showToast('PDF-Text als Kopie dupliziert');
  };

  const handleInsertPdfLassoAsText = () => {
    const pdfSel = pdfLassoSelection();
    const targetPage = pdfSel ? pages().find((p) => p.id === pdfSel.pageId) : undefined;
    if (!pdfSel || !targetPage) return;
    const item = pdfLassoSelectionToCanvasText(pdfSel, { color: 'auto' });
    setPdfLassoSelection(null);
    setEditingText({ pageId: targetPage.id, item });
    props.store.showToast('PDF-Text als Textfeld geöffnet');
  };

  const handleSwitchPdfLassoToBackground = () => {
    const pdfSel = pdfLassoSelection();
    const targetPage = pdfSel ? pages().find((p) => p.id === pdfSel.pageId) : undefined;
    if (!pdfSel || !targetPage) return;
    const snippet =
      createBackgroundSnippetFromBounds(targetPage, pdfSel.rawPolyBounds) ??
      createBackgroundSnippetFromBounds(targetPage, pdfSel.bounds);
    if (!snippet) {
      props.store.showToast('Hintergrund-Ausschnitt konnte nicht erstellt werden');
      return;
    }
    setPdfLassoSelection(null);
    setLassoSelection({
      pageId: targetPage.id,
      strokeIds: [],
      textIds: [],
      imageIds: [],
      backgroundSnippet: snippet,
    });
  };

  const handleLassoPaste = () => {
    const clip = getLassoClipboard();
    const currPage = page();
    if (!clip || !currPage) return;
    if (editingText()) commitEditingText();
    setSelectedImage(null);
    const targetCenter = isInfiniteMode()
      ? infiniteHandle?.getViewportCenterWorld()
      : undefined;
    const { snapshot, nextSelection } = pasteLassoClipboard(currPage, clip, targetCenter);
    props.store.commitCanvasSnapshot(snapshot, undefined, currPage.id);
    setTool('lasso');
    setLassoSelection(nextSelection);
    props.store.showToast(`${formatLassoCountLabel(getLassoItemCount(nextSelection))} eingefügt`);
  };

  onMount(() => {
    const handleDocPointerDown = (e: PointerEvent) => {
      const targetEl =
        e.target instanceof Element
          ? e.target
          : e.target instanceof Node
            ? e.target.parentElement
            : null;
      if (targetEl?.closest('.color-popover')) {
        return;
      }
      if (penMenuOpen() && penMenuRef && !penMenuRef.contains(e.target as Node)) {
        setPenMenuOpen(false);
      }
      if (lassoMenuOpen() && lassoMenuRef && !lassoMenuRef.contains(e.target as Node)) {
        setLassoMenuOpen(false);
      }
      if (shapeMenuOpen() && shapeMenuRef && !shapeMenuRef.contains(e.target as Node)) {
        setShapeMenuOpen(false);
      }
      if (laserMenuOpen() && laserMenuRef && !laserMenuRef.contains(e.target as Node)) {
        setLaserMenuOpen(false);
      }
      if (moreToolsMenuOpen() && moreToolsMenuRef && !moreToolsMenuRef.contains(e.target as Node)) {
        setMoreToolsMenuOpen(false);
      }
      if (paperMenuOpen() && paperMenuRef && !paperMenuRef.contains(e.target as Node)) {
        setPaperMenuOpen(false);
      }
      if (sizeMenuOpen() && sizeMenuRef && !sizeMenuRef.contains(e.target as Node)) {
        setSizeMenuOpen(false);
      }
    };

    const handleDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isPickingExportRegion()) {
          setInfiniteExportRegion(exportRegionBackupBeforePick);
          setIsPickingExportRegion(false);
          openExportDialog(exportRegionBackupBeforePick ? 'region' : 'viewport');
          return;
        }
        if (penMenuOpen()) setPenMenuOpen(false);
        if (lassoMenuOpen()) setLassoMenuOpen(false);
        if (shapeMenuOpen()) setShapeMenuOpen(false);
        if (laserMenuOpen()) setLaserMenuOpen(false);
        if (moreToolsMenuOpen()) setMoreToolsMenuOpen(false);
        if (paperMenuOpen()) setPaperMenuOpen(false);
        if (sizeMenuOpen()) setSizeMenuOpen(false);
        if (overviewOpen()) setOverviewOpen(false);
        if (selectedImage()) setSelectedImage(null);
        if (selectedOcclusion()) setSelectedOcclusion(null);
        if (lassoSelection()) setLassoSelection(null);
        if (pdfLassoSelection()) setPdfLassoSelection(null);
        if (tool() === 'scribble') exitScribbleMode();
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);

      if (
        isPresenting() &&
        !isEditable &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        if (e.key === 'ArrowRight' || e.key === 'PageDown' || (!isInfiniteMode() && e.code === 'Space')) {
          e.preventDefault();
          goToAdjacentPage(1);
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          goToAdjacentPage(-1);
          return;
        }
        if (e.key.toLowerCase() === 'h') {
          e.preventDefault();
          setPresentHudHidden((v) => !v);
          return;
        }
      }

      if (
        !isEditable &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'r'
      ) {
        e.preventDefault();
        toggleRuler();
        return;
      }

      if (
        !isEditable &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'l'
      ) {
        e.preventDefault();
        if (tool() === 'laser') {
          const nextMode: LaserMode = laserMode() === 'dot' ? 'line' : 'dot';
          setLaserMode(nextMode);
          props.store.showToast(
            nextMode === 'dot'
              ? 'Laserpointer: Punkt'
              : 'Laserpointer: Linie (nachleuchtend)'
          );
        } else {
          selectTool('laser');
          props.store.showToast(
            laserMode() === 'dot'
              ? 'Laserpointer aktiv (Punkt) · Taste L wechselt zu Linie'
              : 'Laserpointer aktiv (Linie) · Taste L wechselt zu Punkt'
          );
        }
        return;
      }

      if (!isEditable && (e.key === 'Delete' || e.key === 'Backspace')) {
        if (lassoSelection()) {
          e.preventDefault();
          handleLassoDelete();
          return;
        }
        const selOcc = selectedOcclusion();
        if (selOcc) {
          e.preventDefault();
          setSelectedOcclusion(null);
          props.store.deleteCanvasOcclusion(selOcc.occlusionId, selOcc.pageId);
          props.store.showToast('Verdeckte Stelle entfernt');
          return;
        }
        const sel = selectedImage();
        if (sel) {
          e.preventDefault();
          setSelectedImage(null);
          props.store.deleteCanvasImage(sel.imageId, sel.pageId);
          props.store.showToast('Bild entfernt');
        }
      }

      if (!isEditable && (e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (lassoSelection()) {
          if (key === 'c') {
            e.preventDefault();
            handleLassoCopy();
            return;
          }
          if (key === 'x') {
            e.preventDefault();
            handleLassoCut();
            return;
          }
          if (key === 'd') {
            e.preventDefault();
            handleLassoDuplicate();
            return;
          }
        } else if (pdfLassoSelection()) {
          if (key === 'c') {
            e.preventDefault();
            handleCopyPdfLassoText();
            return;
          }
          if (key === 'd') {
            e.preventDefault();
            handleDuplicatePdfLassoAsText();
            return;
          }
        }
      }
    };

    const handleDocPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);
      if (isEditable) return;

      const files = extractImageFilesFromTransfer(e.clipboardData);
      const currPageId = page()?.id;
      if (files.length > 0 && currPageId) {
        e.preventDefault();
        void importImagesToPage(currPageId, files);
        return;
      }

      if (getLassoClipboard() && currPageId) {
        const plainText = e.clipboardData?.getData('text/plain')?.trim() ?? '';
        if (tool() === 'lasso' || plainText.length === 0) {
          e.preventDefault();
          handleLassoPaste();
        }
      }
    };

    document.addEventListener('pointerdown', handleDocPointerDown);
    document.addEventListener('keydown', handleDocKeyDown);
    document.addEventListener('paste', handleDocPaste);

    let stageRo: ResizeObserver | null = null;
    if (stageWrapperRef) {
      const syncStageSize = () => {
        if (!stageWrapperRef) return;
        const w = stageWrapperRef.clientWidth;
        const h = stageWrapperRef.clientHeight;
        if (w > 0 && h > 0) {
          setStageSize({ width: w, height: h });
          setRulerState((prev) => {
            if (!prev.visible) return prev;
            const clamped = clampRulerCenter(prev.cx, prev.cy, w, h);
            if (clamped.cx === prev.cx && clamped.cy === prev.cy) return prev;
            return { ...prev, cx: clamped.cx, cy: clamped.cy };
          });
        }
      };
      syncStageSize();
      stageRo = new ResizeObserver(syncStageSize);
      stageRo.observe(stageWrapperRef);
    }

    onCleanup(() => {
      stageRo?.disconnect();
      document.removeEventListener('pointerdown', handleDocPointerDown);
      document.removeEventListener('keydown', handleDocKeyDown);
      document.removeEventListener('paste', handleDocPaste);
      if (scrollRafId !== null) cancelAnimationFrame(scrollRafId);
    });
  });

  const openDefaultScribbleBox = () => {
    const currPage = page();
    if (!currPage) return;
    if (editingText()?.pageId === currPage.id) {
      // Upgrade existing open box to a comfortable Scribble wrap width if needed
      const ed = editingText()!;
      if (!ed.item.maxWidth) {
        const fallbackW = isInfiniteMode()
          ? 560
          : Math.max(240, Math.round(currPage.width - ed.item.x - 36));
        setEditingText({
          pageId: ed.pageId,
          item: { ...ed.item, maxWidth: fallbackW },
        });
      }
      return;
    }

    if (editingText()) commitEditingText();
    setSelectedImage(null);

    let x: number;
    let y: number;
    let maxWidth: number;

    if (isInfiniteMode()) {
      const center = infiniteHandle?.getViewportCenterWorld() ?? { x: 340, y: 240 };
      maxWidth = 560;
      x = Math.round(center.x - maxWidth / 2);
      y = Math.round(center.y - 90);
    } else {
      x = currPage.paperConfig.showMargin ? 94 : 44;
      maxWidth = Math.max(260, Math.round(currPage.width - x - 40));
      // Place cleanly below the lowest existing text block on this page, or near top
      let nextY = currPage.paperConfig.pattern === 'lined'
        ? Math.max(currPage.paperConfig.spacing * 1.5, 48)
        : 52;
      for (const t of currPage.texts) {
        const approxLines = Math.max(1, t.text.split('\n').length);
        const bottom = t.y + approxLines * t.fontSize * 1.35 + 24;
        if (bottom > nextY && bottom < currPage.height - 150) {
          nextY = Math.round(bottom);
        }
      }
      y = Math.min(currPage.height - 140, nextY);
    }

    setEditingText({
      pageId: currPage.id,
      item: {
        id: generateId(),
        x,
        y,
        text: '',
        color: penColor(),
        fontSize: textFontSize(),
        fontFamily: textFontFamily(),
        bold: textBold(),
        maxWidth,
      },
    });
  };

  const selectTool = (nextTool: DrawingTool) => {
    // Tapping the active H→Text (Scribble) button again toggles Scribble cleanly OFF
    if (nextTool === 'scribble' && tool() === 'scribble') {
      exitScribbleMode();
      props.store.showToast('Handschrift → Text beendet');
      return;
    }

    if (tool() !== 'scribble') {
      lastNonScribbleTool = tool();
    }

    if (
      editingText() &&
      nextTool !== 'text' &&
      nextTool !== 'scribble'
    ) {
      commitEditingText();
    } else if (nextTool !== 'scribble' && nextTool !== 'text') {
      blurActiveTextInput();
    }

    if (nextTool !== 'select') {
      setSelectedImage(null);
    }
    if (nextTool !== 'occlusion' && nextTool !== 'select') {
      setSelectedOcclusion(null);
    }
    if (nextTool !== 'lasso') {
      setLassoSelection(null);
      setPdfLassoSelection(null);
      setLassoMenuOpen(false);
    }

    setTool(nextTool);
    if (nextTool === 'occlusion') {
      setOcclusionDisplayMode('edit');
      props.store.showToast(
        'Stellen verbergen aktiv — Rahmen aufziehen zum Verdecken · Tippe „Beidseitig“ für A ↔ B'
      );
    }
    if (nextTool !== 'pen') {
      setPenMenuOpen(false);
    }
    if (!isShapeTool(nextTool)) {
      setShapeMenuOpen(false);
    }
    if (nextTool !== 'laser') {
      setLaserMenuOpen(false);
    }
    if (nextTool === 'scribble') {
      openDefaultScribbleBox();
      props.store.showToast(
        'Handschrift → Text (Kritzeln) aktiv · Nochmal auf H→Text oder ✓ zum Beenden'
      );
    }
  };

  const selectShapeTool = (shape: ShapeTool) => {
    setActiveShapeTool(shape);
    selectTool(shape);
    setShapeMenuOpen(false);
  };

  const selectLaserMode = (mode: LaserMode) => {
    setLaserMode(mode);
    selectTool('laser');
    setLaserMenuOpen(false);
  };

  const toggleRuler = () => {
    const currentlyVisible = rulerState().visible;
    setPenMenuOpen(false);
    setLassoMenuOpen(false);
    setShapeMenuOpen(false);
    setLaserMenuOpen(false);
    setMoreToolsMenuOpen(false);
    setPaperMenuOpen(false);
    setSizeMenuOpen(false);

    if (currentlyVisible) {
      setRulerActiveEdge(null);
      setRulerState((prev) => ({ ...prev, visible: false }));
      return;
    }

    const w = stageWrapperRef?.clientWidth || stageSize().width || 800;
    const h = stageWrapperRef?.clientHeight || stageSize().height || 600;
    setStageSize({ width: w, height: h });

    if (!rulerPositionedOnce) {
      rulerPositionedOnce = true;
      setRulerState({
        visible: true,
        cx: Math.round(w * 0.5),
        cy: Math.round(h * 0.44),
        angleDeg: 0,
      });
    } else {
      setRulerState((prev) => {
        const clamped = clampRulerCenter(prev.cx, prev.cy, w, h);
        return { ...prev, visible: true, cx: clamped.cx, cy: clamped.cy };
      });
    }

    if (tool() !== 'pen' && tool() !== 'highlighter') {
      selectTool('pen');
    }
    props.store.showToast(
      'Lineal aktiv — Stift oder Textmarker an der Kante führen · 2 Finger drehen'
    );
  };

  const rulerAdapter: RulerDrawAdapter = {
    acquireLock: (clientX, clientY, strokeWidthCss) => {
      const st = rulerState();
      if (!st.visible || !stageWrapperRef) return null;
      const rect = stageWrapperRef.getBoundingClientRect();
      const geom = computeRulerGeometry(st, rect);
      return trySnapToRulerEdge(clientX, clientY, geom, strokeWidthCss);
    },
    updateActiveLength: (side, logicalLengthPx) => {
      setRulerActiveEdge({
        side,
        lengthCm: formatRulerLengthCm(logicalLengthPx),
      });
    },
    releaseLock: () => {
      setRulerActiveEdge(null);
    },
  };

  const livePagesScale = createMemo(() => {
    const base = docScale();
    const preview = liveZoomPreview();
    const refZoom = livePinchStartZoom() ?? zoom();
    if (preview !== null && refZoom > 0) {
      return base * (preview / refZoom);
    }
    return base;
  });

  const selectPenStyle = (style: PenStyle) => {
    const alreadyActive = tool() === 'pen' && penStyle() === style;
    if (alreadyActive) {
      setShapeMenuOpen(false);
      setLaserMenuOpen(false);
      setMoreToolsMenuOpen(false);
      setPaperMenuOpen(false);
      setSizeMenuOpen(false);
      setPenMenuOpen((v) => !v);
      return;
    }
    setPenStyle(style);
    selectTool('pen');
    setPenMenuOpen(false);
  };

  const resetActivePenTuning = () => {
    const style = penStyle();
    const cfg = PEN_STYLE_CONFIGS[style];
    setPenWidths((prev) => ({ ...prev, [style]: cfg.defaultWidth }));
    if (style === 'fountain') {
      setFountainNibAngle(DEFAULT_FOUNTAIN_NIB_ANGLE);
      setFountainFlatness(DEFAULT_FOUNTAIN_FLATNESS);
    } else if (style === 'brush') {
      setBrushDynamics(DEFAULT_BRUSH_DYNAMICS);
    }
  };

  const openExportDialog = (infiniteScope: InfiniteExportScope = 'viewport') => {
    if (editingText()) commitEditingText();
    if (!note() || !page()) return;
    setPenMenuOpen(false);
    setLassoMenuOpen(false);
    setShapeMenuOpen(false);
    setLaserMenuOpen(false);
    setMoreToolsMenuOpen(false);
    setPaperMenuOpen(false);
    setSizeMenuOpen(false);

    if (isInfiniteMode()) {
      const snap = infiniteHandle?.getViewportSnapshot() ?? {
        camera: { x: 0, y: 0, zoom: infiniteZoom() || 1 },
        viewportWidth: stageSize().width || 800,
        viewportHeight: stageSize().height || 600,
        worldRect: {
          x: 0,
          y: 0,
          width: (stageSize().width || 800) / Math.max(0.25, infiniteZoom() || 1),
          height: (stageSize().height || 600) / Math.max(0.25, infiniteZoom() || 1),
        },
      };
      setInfiniteExportViewport(snap);
      setInfiniteExportScope(infiniteScope);
    } else {
      setInfiniteExportViewport(null);
    }
    setIsPickingExportRegion(false);
    setExportDialogOpen(true);
  };

  const goToAdjacentPage = (delta: -1 | 1) => {
    const list = pages();
    const nextIdx = pageIndex() + delta;
    if (nextIdx >= 0 && nextIdx < list.length) {
      const targetId = list[nextIdx].id;
      props.store.setActivePage(targetId);
      setOverviewOpen(false);
      if (isPresenting()) {
        setZoom(1);
        if (viewportRef) {
          viewportRef.scrollTop = 0;
          viewportRef.scrollLeft = 0;
        }
      } else {
        scrollToPage(targetId);
      }
    }
  };

  const handleAppendPage = (options?: {
    title?: string;
    width?: number;
    height?: number;
  }) => {
    const created = props.store.addPage(options);
    setOverviewOpen(false);
    if (created) {
      scrollToPage(created.id);
    }
  };

  const handleImportFilesAsPages = async (files: File[]) => {
    if (files.length === 0) return;
    if (editingText()) commitEditingText();
    setImportProgress('Dateien werden vorbereitet…');
    try {
      const createdPages = await importFilesAsPages(files, (status) => {
        setImportProgress(status);
      });
      if (createdPages.length === 0) {
        props.store.showToast('Keine gültigen PDF- oder Bilddateien gefunden');
        return;
      }
      const firstAdded = props.store.appendPages(createdPages);
      if (firstAdded) {
        scrollToPage(firstAdded.id);
      }
    } catch {
      props.store.showToast('Fehler beim Importieren der PDF-/Bilddatei');
    } finally {
      setImportProgress(null);
    }
  };

  const pointerTypeLabel = () => {
    const pt = lastPointerType();
    if (pt === 'pen') return 'Stift erkannt';
    if (pt === 'touch') return 'Touch';
    if (pt === 'mouse') return 'Maus';
    return 'Stift / Touch / Maus';
  };

  const colorPalette = createMemo(() =>
    tool() === 'highlighter'
      ? highlighterPalette()
      : tool() === 'laser'
        ? laserPalette()
        : penPalette()
  );

  const hasAnyBackgroundOnNote = createMemo(() =>
    pages().some((p) => Boolean(p.backgroundImage?.src))
  );

  const hasCanvasContent = createMemo(
    () =>
      (page()?.strokes.length ?? 0) > 0 ||
      (page()?.texts.length ?? 0) > 0 ||
      (page()?.images.length ?? 0) > 0
  );

  // Sync compact state & action handlers to NoteHeader (Row 1) via canvasBridge
  createEffect(() => props.canvasBridge.setOverviewOpenState(overviewOpen()));
  createEffect(() => props.canvasBridge.setOcclusionDisplayModeState(occlusionDisplayMode()));
  createEffect(() => props.canvasBridge.setTotalNoteOcclusionsState(totalNoteOcclusions()));
  createEffect(() => props.canvasBridge.setHasCanvasContentState(hasCanvasContent()));
  createEffect(() => props.canvasBridge.setResolvedPaperBgState(resolvedPaperBg()));
  createEffect(() => props.canvasBridge.setFitToWidthState(fitToWidth()));

  onMount(() => {
    const unregister = props.canvasBridge.registerHandlers({
      toggleOverview: () => {
        if (editingText()) commitEditingText();
        setPenMenuOpen(false);
        setShapeMenuOpen(false);
        setLaserMenuOpen(false);
        setMoreToolsMenuOpen(false);
        setSizeMenuOpen(false);
        setPaperMenuOpen(false);
        setOverviewAutoCreator(false);
        setOverviewOpen((v) => !v);
      },
      goToAdjacentPage: (delta) => goToAdjacentPage(delta),
      appendPage: () => handleAppendPage(),
      openSizeMenu: () => {
        setPenMenuOpen(false);
        setShapeMenuOpen(false);
        setLaserMenuOpen(false);
        setMoreToolsMenuOpen(false);
        setPaperMenuOpen(false);
        setSizeMenuOpen(true);
      },
      openPaperMenu: () => {
        setPenMenuOpen(false);
        setShapeMenuOpen(false);
        setLaserMenuOpen(false);
        setMoreToolsMenuOpen(false);
        setSizeMenuOpen(false);
        setPaperMenuOpen(true);
      },
      openExportDialog: () => openExportDialog('viewport'),
      triggerPdfImport: () => pageImportInputRef?.click(),
      clearPage: () => {
        setEditingText(null);
        setSelectedImage(null);
        setLassoSelection(null);
        props.store.clearCanvas();
      },
      undo: () => {
        if (editingText()) setEditingText(null);
        if (lassoSelection()) setLassoSelection(null);
        props.store.undoCanvas();
      },
      redo: () => {
        if (editingText()) setEditingText(null);
        if (lassoSelection()) setLassoSelection(null);
        props.store.redoCanvas();
      },
      setCanvasMode: (mode) => {
        if (mode === 'pages' && isInfiniteMode()) {
          if (editingText()) commitEditingText();
          setSelectedImage(null);
          setLassoSelection(null);
          props.store.updateNoteSettings({ canvasMode: 'pages' });
          props.store.showToast('Seiten-Modus aktiv');
        } else if (mode === 'infinite' && !isInfiniteMode()) {
          if (editingText()) commitEditingText();
          setSelectedImage(null);
          setLassoSelection(null);
          setOverviewOpen(false);
          setSizeMenuOpen(false);
          props.store.updateNoteSettings({ canvasMode: 'infinite' });
          props.store.showToast('Unendlicher Canvas (wie OneNote) aktiv');
        }
      },
      fitInfiniteToContent: () => infiniteHandle?.fitToContent(),
      resetInfiniteView: () => infiniteHandle?.resetView(),
      startCanvasStudy: () => startCanvasStudySession(),
      setOcclusionDisplayMode: (mode) => {
        if (mode === 'hidden') setSelectedOcclusion(null);
        setOcclusionDisplayMode(mode);
      },
      selectOcclusionTool: () => selectTool('occlusion'),
      toggleStylusOnly: () => {
        const next = !stylusOnly();
        setStylusOnlyPersisted(next);
        props.store.showToast(
          next
            ? 'Nur-Stift-Modus aktiv (Stift schreibt · 1 Finger scrollt · 2 Finger zoomen)'
            : 'Touch-Zeichnen aktiv (1 Finger zeichnet · 2 Finger zoomen)'
        );
      },
      toggleFitToWidth: () => {
        const willEnable = !fitToWidth();
        toggleFitToWidth();
        props.store.showToast(
          willEnable
            ? 'Zoom: Automatisch auf Seitenbreite aktiv'
            : 'Zoom: Seitenbreite beendet (100 %)'
        );
      },
    });
    onCleanup(unregister);
  });

  return (
    <section
      class="pane canvas-pane"
      classList={{ 'is-drag-over': isDragOver() }}
      aria-label="Zeichenfläche"
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault();
          setIsDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDragOver(false);
        }
      }}
      onDrop={(e) => {
        setIsDragOver(false);
        const pdfFiles = extractPdfFilesFromTransfer(e.dataTransfer);
        if (pdfFiles.length > 0) {
          e.preventDefault();
          void handleImportFilesAsPages(pdfFiles);
          return;
        }
        const files = extractImageFilesFromTransfer(e.dataTransfer);
        const currPageId = page()?.id;
        if (files.length === 0 || !currPageId) return;
        e.preventDefault();
        void importImagesToPage(currPageId, files);
      }}
    >
      {/* Single-Line Drawing Toolbar (Row 2) */}
      <div
        class="pane-toolbar canvas-toolbar"
        onPointerDown={(e) => {
          if (tool() === 'scribble' || editingText()) {
            const rawTarget = e.target as Node | null;
            const targetEl =
              rawTarget instanceof Element ? rawTarget : rawTarget?.parentElement ?? null;
            if (targetEl?.closest('button') && !targetEl.closest('input, textarea, select')) {
              e.preventDefault();
            }
          }
        }}
      >
        <div class="toolbar-group primary-tools-group">
          {/* Compact Single Pen Split-Button (Active Pen Style + Popover for Ballpoint/Fountain/Brush & Tuning) */}
          <div class="paper-menu-anchor pen-menu-anchor" ref={penMenuRef}>
            <div
              class="pen-style-group is-compact-pen"
              classList={{ 'is-pen-active': tool() === 'pen' }}
              role="group"
              aria-label="Stift"
            >
              <button
                type="button"
                class="tool-btn pen-style-btn"
                classList={{ 'is-active': tool() === 'pen' }}
                onPointerDown={(e) => {
                  if (tool() === 'scribble' || editingText()) {
                    e.preventDefault();
                  }
                }}
                onClick={() => selectPenStyle(penStyle())}
                title={
                  tool() === 'pen'
                    ? `${penStyleConfig().label} aktiv — nochmal tippen für Stiftarten & Optionen`
                    : `${penStyleConfig().label} auswählen`
                }
                aria-label={penStyleConfig().label}
                aria-pressed={tool() === 'pen'}
              >
                {penStyle() === 'ballpoint' && <IconBallpointPen size={15} />}
                {penStyle() === 'fountain' && <IconFountainPen size={15} />}
                {penStyle() === 'brush' && <IconBrushPen size={15} />}
              </button>
              <button
                type="button"
                class="pen-options-trigger"
                classList={{ 'is-open': penMenuOpen() }}
                onPointerDown={(e) => {
                  if (tool() === 'scribble' || editingText()) {
                    e.preventDefault();
                  }
                }}
                onClick={() => {
                  setLassoMenuOpen(false);
                  setShapeMenuOpen(false);
                  setLaserMenuOpen(false);
                  setMoreToolsMenuOpen(false);
                  setPaperMenuOpen(false);
                  setSizeMenuOpen(false);
                  if (tool() !== 'pen') selectTool('pen');
                  setPenMenuOpen((v) => !v);
                }}
                title="Stiftart wechseln & Spitze konfigurieren (Kugelschreiber, Füller, Pinsel)"
                aria-label="Stift-Optionen öffnen"
                aria-expanded={penMenuOpen()}
              >
                <IconChevronDown size={12} />
              </button>
            </div>

            <Show when={penMenuOpen()}>
              <div
                class="paper-popover pen-popover"
                role="dialog"
                aria-label="Stiftart konfigurieren"
              >
                <div class="paper-popover-header">
                  <span>Stiftart &amp; Spitze</span>
                  <div class="pen-popover-head-actions">
                    <button
                      type="button"
                      class="icon-btn-xs"
                      onClick={() => resetActivePenTuning()}
                      title={`${penStyleConfig().label} auf Standard zurücksetzen`}
                      aria-label="Zurücksetzen"
                    >
                      <IconRotateCcw size={13} />
                    </button>
                    <button
                      type="button"
                      class="icon-btn-xs"
                      onClick={() => setPenMenuOpen(false)}
                      aria-label="Schließen"
                    >
                      <IconX size={14} />
                    </button>
                  </div>
                </div>

                <div class="pen-option-list">
                  <For each={PEN_STYLE_ORDER}>
                    {(style) => {
                      const cfg = PEN_STYLE_CONFIGS[style];
                      const isSelected = () => penStyle() === style;
                      return (
                        <button
                          type="button"
                          class="pen-option-card"
                          classList={{ 'is-active': isSelected() }}
                          onClick={() => {
                            setPenStyle(style);
                            if (tool() !== 'pen') selectTool('pen');
                          }}
                        >
                          <div class="pen-option-top">
                            <span class="pen-option-icon">
                              {style === 'ballpoint' && <IconBallpointPen size={16} />}
                              {style === 'fountain' && <IconFountainPen size={16} />}
                              {style === 'brush' && <IconBrushPen size={16} />}
                            </span>
                            <div class="pen-option-meta">
                              <span class="pen-option-name">{cfg.label}</span>
                              <span class="pen-option-desc">{cfg.description}</span>
                            </div>
                          </div>
                          <div class="pen-option-preview">
                            <PenPreviewCanvas
                              penStyle={style}
                              color={resolvedPenPreviewColor()}
                              width={penWidths()[style] ?? cfg.defaultWidth}
                              nibAngle={fountainNibAngle()}
                              nibFlatness={fountainFlatness()}
                              brushDynamics={brushDynamics()}
                            />
                          </div>
                        </button>
                      );
                    }}
                  </For>
                </div>

                <Show when={penStyle() === 'fountain'}>
                  <div class="paper-section pen-tuning-section">
                    <div class="paper-slider-head">
                      <span class="paper-section-label">Federwinkel (Kalligrafie)</span>
                      <span class="paper-slider-val">{Math.round(fountainNibAngle())}°</span>
                    </div>
                    <div class="pen-angle-pills">
                      <For each={FOUNTAIN_ANGLE_PRESETS}>
                        {(preset) => (
                          <button
                            type="button"
                            class="pattern-pill"
                            classList={{
                              'is-active': Math.abs(fountainNibAngle() - preset.value) < 3,
                            }}
                            onClick={() => setFountainNibAngle(preset.value)}
                          >
                            {preset.label}
                          </button>
                        )}
                      </For>
                    </div>
                    <div class="paper-slider-head pen-subslider-head">
                      <span class="paper-section-label">Feder-Kontrast (Schmal / Breit)</span>
                      <span class="paper-slider-val">
                        {Math.round(fountainFlatness() * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      class="paper-range"
                      min={0.18}
                      max={0.78}
                      step={0.02}
                      value={fountainFlatness()}
                      onInput={(e) => setFountainFlatness(Number(e.currentTarget.value))}
                    />
                  </div>
                </Show>

                <Show when={penStyle() === 'brush'}>
                  <div class="paper-section pen-tuning-section">
                    <div class="paper-slider-head">
                      <span class="paper-section-label">Druck- &amp; Spitzen-Dynamik</span>
                      <span class="paper-slider-val">
                        {Math.round(brushDynamics() * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      class="paper-range"
                      min={0.55}
                      max={1.45}
                      step={0.05}
                      value={brushDynamics()}
                      onInput={(e) => setBrushDynamics(Number(e.currentTarget.value))}
                    />
                    <div class="spacing-presets">
                      <For each={BRUSH_DYNAMICS_PRESETS}>
                        {(preset) => (
                          <button
                            type="button"
                            class="mini-reset-btn"
                            classList={{
                              'is-active': Math.abs(brushDynamics() - preset.value) < 0.08,
                            }}
                            onClick={() => setBrushDynamics(preset.value)}
                          >
                            {preset.label}
                          </button>
                        )}
                      </For>
                    </div>
                  </div>
                </Show>

                <Show when={penStyle() === 'ballpoint'}>
                  <div class="pen-ballpoint-hint">
                    Konstante, saubere Linie mit minimaler Drucknuance — ideal für dichte Notizen,
                    Formeln und Skizzen.
                  </div>
                </Show>

                <label class="shape-toggle-row pen-hold-shape-row">
                  <span class="shape-toggle-text">
                    <span class="shape-toggle-label">Zeichnen &amp; Halten</span>
                    <span class="shape-toggle-sub">
                      Kurz stillhalten → glättet automatisch zur Form
                    </span>
                  </span>
                  <span class="toggle-switch">
                    <input
                      type="checkbox"
                      checked={drawAndHoldShapes()}
                      onChange={(e) => setDrawAndHoldPersisted(e.currentTarget.checked)}
                    />
                    <span class="toggle-slider" />
                  </span>
                </label>
              </div>
            </Show>
          </div>

          {/* Highlighter */}
          <button
            type="button"
            class="tool-btn"
            classList={{ 'is-active': tool() === 'highlighter' }}
            onPointerDown={(e) => {
              if (tool() === 'scribble' || editingText()) e.preventDefault();
            }}
            onClick={() => selectTool('highlighter')}
            title="Textmarker"
            aria-label="Textmarker"
          >
            <IconHighlighter size={15} />
          </button>

          {/* Eraser */}
          <button
            type="button"
            class="tool-btn"
            classList={{ 'is-active': tool() === 'eraser' }}
            onPointerDown={(e) => {
              if (tool() === 'scribble' || editingText()) e.preventDefault();
            }}
            onClick={() => selectTool('eraser')}
            title="Radierer"
            aria-label="Radierer"
          >
            <IconEraser size={15} />
          </button>

          {/* Lasso Split-Button + Ebenenauswahl Popover */}
          <div class="paper-menu-anchor lasso-menu-anchor" ref={lassoMenuRef}>
            <div
              class="shape-tool-group lasso-tool-group"
              classList={{
                'is-shape-active': tool() === 'lasso',
                'has-filter-active': isLassoLayerFilterCustom(lassoLayers()),
              }}
              role="group"
              aria-label="Lasso"
            >
              <button
                type="button"
                class="tool-btn shape-main-btn lasso-main-btn"
                classList={{ 'is-active': tool() === 'lasso' }}
                onPointerDown={(e) => {
                  if (tool() === 'scribble' || editingText()) e.preventDefault();
                }}
                onClick={() => {
                  if (tool() === 'lasso') {
                    setPenMenuOpen(false);
                    setShapeMenuOpen(false);
                    setLaserMenuOpen(false);
                    setMoreToolsMenuOpen(false);
                    setPaperMenuOpen(false);
                    setSizeMenuOpen(false);
                    setLassoMenuOpen((v) => !v);
                  } else {
                    setLassoMenuOpen(false);
                    selectTool('lasso');
                  }
                }}
                title={
                  tool() === 'lasso'
                    ? 'Lasso aktiv — nochmal tippen für Ebenenauswahl'
                    : 'Lasso (Einkreisen, Texte & Bilder auswählen, Verschieben & Skalieren)'
                }
                aria-label="Lasso"
                aria-pressed={tool() === 'lasso'}
              >
                <IconLasso size={15} />
                <Show when={isLassoLayerFilterCustom(lassoLayers())}>
                  <span class="tool-active-dot" aria-hidden="true" />
                </Show>
              </button>
              <button
                type="button"
                class="pen-options-trigger shape-options-trigger"
                classList={{ 'is-open': lassoMenuOpen() }}
                onPointerDown={(e) => {
                  if (tool() === 'scribble' || editingText()) e.preventDefault();
                }}
                onClick={() => {
                  setPenMenuOpen(false);
                  setShapeMenuOpen(false);
                  setLaserMenuOpen(false);
                  setMoreToolsMenuOpen(false);
                  setPaperMenuOpen(false);
                  setSizeMenuOpen(false);
                  if (tool() !== 'lasso') selectTool('lasso');
                  setLassoMenuOpen((v) => !v);
                }}
                title="Lasso-Ebenen auswählen (Stift & Formen, Textmarker, Texte, Bilder)"
                aria-label="Lasso-Ebenen öffnen"
                aria-expanded={lassoMenuOpen()}
              >
                <IconChevronDown size={12} />
              </button>
            </div>

            <Show when={lassoMenuOpen()}>
              <div
                class="paper-popover shape-popover lasso-popover"
                role="dialog"
                aria-label="Lasso-Ebenen auswählen"
              >
                <div class="paper-popover-header">
                  <span>Lasso-Ebenen</span>
                  <div class="pen-popover-head-actions">
                    <Show when={isLassoLayerFilterCustom(lassoLayers())}>
                      <button
                        type="button"
                        class="icon-btn-xs"
                        onClick={resetLassoLayers}
                        title="Alle Ebenen wieder aktivieren"
                        aria-label="Alle Ebenen aktivieren"
                      >
                        <IconRotateCcw size={13} />
                      </button>
                    </Show>
                    <button
                      type="button"
                      class="icon-btn-xs"
                      onClick={() => setLassoMenuOpen(false)}
                      aria-label="Schließen"
                    >
                      <IconX size={14} />
                    </button>
                  </div>
                </div>

                <div class="lasso-layer-toggle-list">
                  <label class="shape-toggle-row">
                    <span class="shape-toggle-text">
                      <span class="shape-toggle-label">Stift &amp; Formen</span>
                      <span class="shape-toggle-sub">Handschrift &amp; geometrische Formen</span>
                    </span>
                    <span class="toggle-switch">
                      <input
                        type="checkbox"
                        checked={lassoLayers().strokes}
                        onChange={() => toggleLassoLayer('strokes')}
                      />
                      <span class="toggle-slider" />
                    </span>
                  </label>

                  <label class="shape-toggle-row">
                    <span class="shape-toggle-text">
                      <span class="shape-toggle-label">Textmarker</span>
                      <span class="shape-toggle-sub">Markierungen im Hintergrund</span>
                    </span>
                    <span class="toggle-switch">
                      <input
                        type="checkbox"
                        checked={lassoLayers().highlighter}
                        onChange={() => toggleLassoLayer('highlighter')}
                      />
                      <span class="toggle-slider" />
                    </span>
                  </label>

                  <label class="shape-toggle-row">
                    <span class="shape-toggle-text">
                      <span class="shape-toggle-label">Texte</span>
                      <span class="shape-toggle-sub">Textfelder &amp; PDF-Text kopieren</span>
                    </span>
                    <span class="toggle-switch">
                      <input
                        type="checkbox"
                        checked={lassoLayers().texts}
                        onChange={() => toggleLassoLayer('texts')}
                      />
                      <span class="toggle-slider" />
                    </span>
                  </label>

                  <label class="shape-toggle-row">
                    <span class="shape-toggle-text">
                      <span class="shape-toggle-label">Bilder</span>
                      <span class="shape-toggle-sub">Eingefügte Bilder verschieben &amp; skalieren</span>
                    </span>
                    <span class="toggle-switch">
                      <input
                        type="checkbox"
                        checked={lassoLayers().images}
                        onChange={() => toggleLassoLayer('images')}
                      />
                      <span class="toggle-slider" />
                    </span>
                  </label>

                  <label class="shape-toggle-row">
                    <span class="shape-toggle-text">
                      <span class="shape-toggle-label">Hintergrund</span>
                      <span class="shape-toggle-sub">PDF- &amp; Bild-Ausschnitt mitkopieren</span>
                    </span>
                    <span class="toggle-switch">
                      <input
                        type="checkbox"
                        checked={lassoLayers().background}
                        onChange={() => toggleLassoLayer('background')}
                      />
                      <span class="toggle-slider" />
                    </span>
                  </label>
                </div>

                <div class="pen-ballpoint-hint">
                  Ziehen verschiebt &amp; kopiert Text oder PDF-Ausschnitte direkt · Seitengriffe ändern die Textbreite.
                </div>
              </div>
            </Show>
          </div>

          {/* Grouped Geometric Shapes Split-Button + Popover (Linie, Pfeil, Rechteck, Ellipse) */}
          <div class="paper-menu-anchor shape-menu-anchor" ref={shapeMenuRef}>
            <div
              class="shape-tool-group"
              classList={{ 'is-shape-active': isShapeTool(tool()) }}
              role="group"
              aria-label="Geometrische Formen"
            >
              <button
                type="button"
                class="tool-btn shape-main-btn"
                classList={{ 'is-active': isShapeTool(tool()) }}
                onPointerDown={(e) => {
                  if (tool() === 'scribble' || editingText()) {
                    e.preventDefault();
                  }
                }}
                onClick={() => {
                  if (isShapeTool(tool())) {
                    setPenMenuOpen(false);
                    setLassoMenuOpen(false);
                    setLaserMenuOpen(false);
                    setMoreToolsMenuOpen(false);
                    setPaperMenuOpen(false);
                    setSizeMenuOpen(false);
                    setShapeMenuOpen((v) => !v);
                  } else {
                    setShapeMenuOpen(false);
                    selectTool(activeShapeTool());
                  }
                }}
                title={
                  isShapeTool(tool())
                    ? `${SHAPE_TOOL_LABEL_MAP.get(activeShapeTool()) ?? 'Form'} aktiv — nochmal tippen für alle Formen`
                    : `Formen (${SHAPE_TOOL_LABEL_MAP.get(activeShapeTool()) ?? 'Freihand-Form'})`
                }
                aria-label={`Form: ${SHAPE_TOOL_LABEL_MAP.get(activeShapeTool()) ?? 'Freihand-Form'}`}
                aria-pressed={isShapeTool(tool())}
              >
                {activeShapeTool() === 'auto-shape' && <IconAutoShape size={15} />}
                {activeShapeTool() === 'line' && <IconLine size={15} />}
                {activeShapeTool() === 'arrow' && <IconArrow size={15} />}
                {activeShapeTool() === 'rect' && <IconRect size={15} />}
                {activeShapeTool() === 'ellipse' && <IconEllipse size={15} />}
                {activeShapeTool() === 'triangle' && <IconTriangle size={15} />}
              </button>
              <button
                type="button"
                class="pen-options-trigger shape-options-trigger"
                classList={{ 'is-open': shapeMenuOpen() }}
                onPointerDown={(e) => {
                  if (tool() === 'scribble' || editingText()) {
                    e.preventDefault();
                  }
                }}
                onClick={() => {
                  setPenMenuOpen(false);
                  setLassoMenuOpen(false);
                  setLaserMenuOpen(false);
                  setMoreToolsMenuOpen(false);
                  setPaperMenuOpen(false);
                  setSizeMenuOpen(false);
                  setShapeMenuOpen((v) => !v);
                }}
                title="Formen auswählen (Freihand-Erkennung, Linie, Pfeil, Rechteck, Ellipse, Dreieck)"
                aria-label="Formen öffnen"
                aria-expanded={shapeMenuOpen()}
              >
                <IconChevronDown size={12} />
              </button>
            </div>

            <Show when={shapeMenuOpen()}>
              <div
                class="paper-popover shape-popover"
                role="dialog"
                aria-label="Formen"
              >
                <div class="paper-popover-header">
                  <span>Formen</span>
                  <button
                    type="button"
                    class="icon-btn-xs"
                    onClick={() => setShapeMenuOpen(false)}
                    aria-label="Schließen"
                  >
                    <IconX size={14} />
                  </button>
                </div>

                {/* Featured GoodNotes-style Freehand Shape Recognition */}
                <button
                  type="button"
                  class="shape-featured-card"
                  classList={{ 'is-active': tool() === 'auto-shape' }}
                  onClick={() => selectShapeTool('auto-shape')}
                >
                  <span class="shape-option-icon">
                    <IconAutoShape size={19} />
                  </span>
                  <span class="shape-featured-meta">
                    <span class="shape-featured-title-row">
                      <span class="shape-option-label">Freihand-Form</span>
                      <span class="shape-featured-badge">Auto</span>
                    </span>
                    <span class="shape-option-desc">
                      Linie, Pfeil, Kreis, Rechteck, Dreieck, Raute, Polygon &amp; Bogen
                    </span>
                  </span>
                </button>

                <div class="shape-section-caption">Zieh-Formen</div>
                <div class="shape-classic-grid">
                  <For each={CLASSIC_SHAPE_TOOL_ITEMS}>
                    {(item) => {
                      const isSelected = () => tool() === item.id;
                      return (
                        <button
                          type="button"
                          class="shape-option-card shape-classic-card"
                          classList={{ 'is-active': isSelected() }}
                          onClick={() => selectShapeTool(item.id)}
                          title={item.description}
                        >
                          <span class="shape-option-icon">
                            {item.id === 'line' && <IconLine size={16} />}
                            {item.id === 'arrow' && <IconArrow size={16} />}
                            {item.id === 'rect' && <IconRect size={16} />}
                            {item.id === 'ellipse' && <IconEllipse size={16} />}
                            {item.id === 'triangle' && <IconTriangle size={16} />}
                          </span>
                          <span class="shape-option-label">{item.label}</span>
                        </button>
                      );
                    }}
                  </For>
                </div>

                <div class="shape-toggle-list">
                  <label class="shape-toggle-row">
                    <span class="shape-toggle-text">
                      <span class="shape-toggle-label">Füllung</span>
                      <span class="shape-toggle-sub">Geschlossene Formen leicht füllen</span>
                    </span>
                    <span class="toggle-switch">
                      <input
                        type="checkbox"
                        checked={shapeFill()}
                        onChange={(e) => setShapeFill(e.currentTarget.checked)}
                      />
                      <span class="toggle-slider" />
                    </span>
                  </label>

                  <label class="shape-toggle-row">
                    <span class="shape-toggle-text">
                      <span class="shape-toggle-label">An Formen einrasten</span>
                      <span class="shape-toggle-sub">Endpunkte &amp; Ecken verbinden</span>
                    </span>
                    <span class="toggle-switch">
                      <input
                        type="checkbox"
                        checked={shapeSnapToOthers()}
                        onChange={(e) => setShapeSnapToOthers(e.currentTarget.checked)}
                      />
                      <span class="toggle-slider" />
                    </span>
                  </label>

                  <label class="shape-toggle-row">
                    <span class="shape-toggle-text">
                      <span class="shape-toggle-label">Zeichnen &amp; Halten</span>
                      <span class="shape-toggle-sub">Auch direkt im Stift &amp; Textmarker</span>
                    </span>
                    <span class="toggle-switch">
                      <input
                        type="checkbox"
                        checked={drawAndHoldShapes()}
                        onChange={(e) => setDrawAndHoldPersisted(e.currentTarget.checked)}
                      />
                      <span class="toggle-slider" />
                    </span>
                  </label>
                </div>

                <div class="shape-width-row">
                  <span class="paper-section-label">Linienstärke</span>
                  <div class="shape-width-pills">
                    <For each={SHAPE_SIZES}>
                      {(preset) => (
                        <button
                          type="button"
                          class="mini-reset-btn"
                          classList={{ 'is-active': Math.abs(shapeWidth() - preset.value) < 0.45 }}
                          onClick={() => setShapeWidth(preset.value)}
                        >
                          {preset.label}
                        </button>
                      )}
                    </For>
                  </div>
                </div>
              </div>
            </Show>
          </div>

          {/* Text Tool */}
          <button
            type="button"
            class="tool-btn"
            classList={{ 'is-active': tool() === 'text' }}
            onPointerDown={(e) => {
              if (tool() === 'scribble' || editingText()) e.preventDefault();
            }}
            onClick={() => selectTool('text')}
            title="Text auf Canvas"
            aria-label="Text auf Canvas"
          >
            <IconText size={15} />
          </button>

          {/* Laser Pointer Split-Button + Popover (Punkt & Linie) */}
          <div class="paper-menu-anchor laser-menu-anchor" ref={laserMenuRef}>
            <div
              class="shape-tool-group laser-tool-group"
              classList={{ 'is-laser-active': tool() === 'laser' }}
              style={{ '--laser-accent': laserColor() }}
              role="group"
              aria-label="Laserpointer"
            >
              <button
                type="button"
                class="tool-btn shape-main-btn laser-main-btn"
                classList={{ 'is-active': tool() === 'laser' }}
                onPointerDown={(e) => {
                  if (tool() === 'scribble' || editingText()) e.preventDefault();
                }}
                onClick={() => {
                  if (tool() === 'laser') {
                    setPenMenuOpen(false);
                    setLassoMenuOpen(false);
                    setShapeMenuOpen(false);
                    setMoreToolsMenuOpen(false);
                    setPaperMenuOpen(false);
                    setSizeMenuOpen(false);
                    setLaserMenuOpen((v) => !v);
                  } else {
                    setLaserMenuOpen(false);
                    selectTool('laser');
                  }
                }}
                title={
                  tool() === 'laser'
                    ? `Laserpointer (${laserMode() === 'dot' ? 'Punkt' : 'Linie'}) aktiv — nochmal tippen für Optionen (Taste L wechselt Modus)`
                    : `Laserpointer (${laserMode() === 'dot' ? 'Punkt' : 'Linie'}) · Taste L`
                }
                aria-label={`Laserpointer: ${laserMode() === 'dot' ? 'Punkt' : 'Linie'}`}
                aria-pressed={tool() === 'laser'}
              >
                {laserMode() === 'dot' ? (
                  <IconLaserDot size={15} />
                ) : (
                  <IconLaserLine size={15} />
                )}
              </button>
              <button
                type="button"
                class="pen-options-trigger shape-options-trigger"
                classList={{ 'is-open': laserMenuOpen() }}
                onPointerDown={(e) => {
                  if (tool() === 'scribble' || editingText()) e.preventDefault();
                }}
                onClick={() => {
                  setPenMenuOpen(false);
                  setLassoMenuOpen(false);
                  setShapeMenuOpen(false);
                  setMoreToolsMenuOpen(false);
                  setPaperMenuOpen(false);
                  setSizeMenuOpen(false);
                  if (tool() !== 'laser') selectTool('laser');
                  setLaserMenuOpen((v) => !v);
                }}
                title="Laserpointer-Optionen (Punkt, Linie, Nachleuchtdauer)"
                aria-label="Laserpointer-Optionen öffnen"
                aria-expanded={laserMenuOpen()}
              >
                <IconChevronDown size={12} />
              </button>
            </div>

            <Show when={laserMenuOpen()}>
              <div
                class="paper-popover shape-popover laser-popover"
                role="dialog"
                aria-label="Laserpointer konfigurieren"
              >
                <div class="paper-popover-header">
                  <span>Laserpointer</span>
                  <button
                    type="button"
                    class="icon-btn-xs"
                    onClick={() => setLaserMenuOpen(false)}
                    aria-label="Schließen"
                  >
                    <IconX size={14} />
                  </button>
                </div>

                <div class="shape-option-grid laser-mode-grid">
                  <button
                    type="button"
                    class="shape-option-card laser-option-card"
                    classList={{ 'is-active': laserMode() === 'dot' }}
                    style={{ '--laser-accent': laserColor() }}
                    onClick={() => selectLaserMode('dot')}
                  >
                    <span class="shape-option-icon">
                      <IconLaserDot size={18} />
                    </span>
                    <span class="shape-option-label">Punkt</span>
                    <span class="shape-option-desc">Leuchtpunkt zum Zeigen</span>
                  </button>
                  <button
                    type="button"
                    class="shape-option-card laser-option-card"
                    classList={{ 'is-active': laserMode() === 'line' }}
                    style={{ '--laser-accent': laserColor() }}
                    onClick={() => selectLaserMode('line')}
                  >
                    <span class="shape-option-icon">
                      <IconLaserLine size={18} />
                    </span>
                    <span class="shape-option-label">Linie</span>
                    <span class="shape-option-desc">Nachleuchtende Spur</span>
                  </button>
                </div>

                <Show when={laserMode() === 'line'}>
                  <div class="shape-width-row">
                    <span class="paper-section-label">Nachleuchten</span>
                    <div class="shape-width-pills">
                      <For each={LASER_FADE_PRESETS}>
                        {(preset) => (
                          <button
                            type="button"
                            class="mini-reset-btn"
                            classList={{ 'is-active': laserFade() === preset.id }}
                            onClick={() => setLaserFade(preset.id)}
                          >
                            {preset.label}
                          </button>
                        )}
                      </For>
                    </div>
                  </div>
                </Show>

                <div class="shape-width-row">
                  <span class="paper-section-label">Größe</span>
                  <div class="shape-width-pills">
                    <For each={LASER_SIZE_PRESETS}>
                      {(preset) => (
                        <button
                          type="button"
                          class="mini-reset-btn"
                          classList={{ 'is-active': Math.abs(laserSize() - preset.value) < 1.2 }}
                          onClick={() => setLaserSize(preset.value)}
                        >
                          {preset.label}
                        </button>
                      )}
                    </For>
                  </div>
                </div>

                <div class="pen-ballpoint-hint">
                  Verblasst automatisch und verändert deine Notiz nicht. Taste <strong>L</strong>{' '}
                  wechselt direkt zwischen Punkt &amp; Linie.
                </div>
              </div>
            </Show>
          </div>

          {/* Secondary Tools & Insert Quick-Menu (+ / Active Secondary Tool) */}
          <div class="paper-menu-anchor more-tools-anchor" ref={moreToolsMenuRef}>
            <button
              type="button"
              class="tool-btn more-tools-trigger"
              classList={{
                'is-active': isSecondaryTool(tool()),
                'is-open': moreToolsMenuOpen(),
                'has-ruler-active': rulerState().visible,
              }}
              onPointerDown={(e) => {
                if (tool() === 'scribble' || editingText()) e.preventDefault();
              }}
              onClick={() => {
                setPenMenuOpen(false);
                setLassoMenuOpen(false);
                setShapeMenuOpen(false);
                setLaserMenuOpen(false);
                setPaperMenuOpen(false);
                setSizeMenuOpen(false);
                setMoreToolsMenuOpen((v) => !v);
              }}
              title="Weitere Werkzeuge & Einfügen (Auswählen, Kritzeln, Lineal, Verdecken, Bild)"
              aria-label="Weitere Werkzeuge & Einfügen"
              aria-expanded={moreToolsMenuOpen()}
            >
              {tool() === 'select' ? (
                <IconPointer size={15} />
              ) : tool() === 'scribble' ? (
                <IconScribble size={15} />
              ) : tool() === 'occlusion' ? (
                <IconOcclusion size={15} />
              ) : (
                <IconPlus size={15} />
              )}
              <Show when={rulerState().visible}>
                <span class="tool-active-dot" aria-hidden="true" />
              </Show>
            </button>

            <Show when={moreToolsMenuOpen()}>
              <div
                class="paper-popover more-tools-popover"
                role="dialog"
                aria-label="Weitere Werkzeuge & Einfügen"
              >
                <div class="paper-popover-header">
                  <span>Werkzeuge &amp; Einfügen</span>
                  <button
                    type="button"
                    class="icon-btn-xs"
                    onClick={() => setMoreToolsMenuOpen(false)}
                    aria-label="Schließen"
                  >
                    <IconX size={14} />
                  </button>
                </div>

                <div class="mt-list">
                  <button
                    type="button"
                    class="mt-item"
                    classList={{ 'is-active': tool() === 'select' }}
                    onClick={() => {
                      setMoreToolsMenuOpen(false);
                      selectTool('select');
                    }}
                  >
                    <IconPointer size={15} />
                    <span class="mt-item-label">Auswählen (PDF-Text, Text &amp; Bilder)</span>
                  </button>

                  <button
                    type="button"
                    class="mt-item"
                    classList={{ 'is-active': tool() === 'scribble' }}
                    onClick={() => {
                      setMoreToolsMenuOpen(false);
                      selectTool('scribble');
                    }}
                  >
                    <IconScribble size={15} />
                    <span class="mt-item-label">Handschrift → Text (Kritzeln)</span>
                  </button>

                  <button
                    type="button"
                    class="mt-item"
                    classList={{ 'is-active': rulerState().visible }}
                    onClick={() => {
                      setMoreToolsMenuOpen(false);
                      toggleRuler();
                    }}
                  >
                    <IconRuler size={15} />
                    <span class="mt-item-label">Lineal</span>
                    <span class="mt-item-badge">
                      {rulerState().visible ? 'An' : 'R'}
                    </span>
                  </button>

                  <button
                    type="button"
                    class="mt-item"
                    classList={{ 'is-active': tool() === 'occlusion' }}
                    onClick={() => {
                      setMoreToolsMenuOpen(false);
                      selectTool('occlusion');
                    }}
                  >
                    <IconOcclusion size={15} />
                    <span class="mt-item-label">Stellen verbergen (Karteikarte)</span>
                  </button>

                  <Show when={totalNoteOcclusions() > 0 && occlusionDisplayMode() !== 'study'}>
                    <button
                      type="button"
                      class="mt-item is-accent-row"
                      onClick={() => {
                        setMoreToolsMenuOpen(false);
                        startCanvasStudySession();
                      }}
                    >
                      <IconPlay size={14} />
                      <span class="mt-item-label">Im Canvas üben</span>
                      <span class="mt-item-badge">{totalNoteOcclusions()}</span>
                    </button>
                  </Show>

                  <div class="qm-divider" />

                  <button
                    type="button"
                    class="mt-item"
                    onClick={() => {
                      setMoreToolsMenuOpen(false);
                      imageFileInputRef?.click();
                    }}
                  >
                    <IconImage size={15} />
                    <span class="mt-item-label">Bild auf Seite einfügen</span>
                  </button>

                  <Show when={!isInfiniteMode()}>
                    <button
                      type="button"
                      class="mt-item"
                      onClick={() => {
                        setMoreToolsMenuOpen(false);
                        pageImportInputRef?.click();
                      }}
                    >
                      <IconFileUp size={15} />
                      <span class="mt-item-label">PDF / Bild als Seite</span>
                    </button>
                  </Show>
                </div>
              </div>
            </Show>
          </div>

          <input
            ref={imageFileInputRef}
            type="file"
            accept="image/*"
            multiple
            class="sr-only"
            onChange={(e) => {
              const files = Array.from(e.currentTarget.files ?? []);
              const currPageId = page()?.id;
              if (files.length > 0 && currPageId) {
                void importImagesToPage(currPageId, files);
              }
              e.currentTarget.value = '';
            }}
          />
          <input
            ref={pageImportInputRef}
            type="file"
            accept="application/pdf,.pdf,image/*"
            multiple
            class="sr-only"
            onChange={(e) => {
              const files = Array.from(e.currentTarget.files ?? []);
              if (files.length > 0) void handleImportFilesAsPages(files);
              e.currentTarget.value = '';
            }}
          />
        </div>

        <div class="toolbar-divider" />

        {/* Contextual Controls (Lasso layers + clipboard paste, Scribble, or Occlusion) */}
        <Show when={tool() === 'lasso'}>
          <div class="toolbar-group lasso-inline-layers" role="group" aria-label="Lasso-Ebenen">
            <button
              type="button"
              class="lasso-layer-chip"
              classList={{ 'is-active': lassoLayers().strokes }}
              onClick={() => toggleLassoLayer('strokes')}
              title="Stift & Formen im Lasso ein-/ausschließen"
            >
              Stift &amp; Formen
            </button>
            <button
              type="button"
              class="lasso-layer-chip"
              classList={{ 'is-active': lassoLayers().highlighter }}
              onClick={() => toggleLassoLayer('highlighter')}
              title="Textmarker im Lasso ein-/ausschließen"
            >
              Textmarker
            </button>
            <button
              type="button"
              class="lasso-layer-chip"
              classList={{ 'is-active': lassoLayers().texts }}
              onClick={() => toggleLassoLayer('texts')}
              title="Texte & PDF-Text im Lasso ein-/ausschließen"
            >
              Texte
            </button>
            <button
              type="button"
              class="lasso-layer-chip"
              classList={{ 'is-active': lassoLayers().images }}
              onClick={() => toggleLassoLayer('images')}
              title="Bilder im Lasso ein-/ausschließen"
            >
              Bilder
            </button>
            <Show when={hasAnyBackgroundOnNote() || lassoLayers().background}>
              <button
                type="button"
                class="lasso-layer-chip"
                classList={{ 'is-active': lassoLayers().background }}
                onClick={() => toggleLassoLayer('background')}
                title="PDF- & Bild-Hintergrund als Ausschnitt mitkopieren"
              >
                Hintergrund
              </button>
            </Show>
            <Show when={getLassoClipboard()}>
              <button
                type="button"
                class="tool-pill"
                onClick={() => handleLassoPaste()}
                title="Kopierte Lasso-Auswahl auf dieser Seite einfügen (Strg+V)"
              >
                <IconClipboardPaste size={14} />
                <span>Einfügen</span>
              </button>
            </Show>
          </div>
          <div class="toolbar-divider lasso-inline-divider" />
        </Show>

        <Show when={tool() === 'scribble'}>
          <div class="toolbar-group">
            <button
              type="button"
              class="tool-pill is-active"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => exitScribbleMode()}
              title="Handschrift → Text beenden"
            >
              <IconCheck size={13} />
              <span>Kritzeln fertig</span>
            </button>
          </div>
          <div class="toolbar-divider" />
        </Show>

        <Show when={tool() === 'occlusion'}>
          <div class="toolbar-group occlusion-controls-group">
            <Show when={totalNoteOcclusions() > 0}>
              <button
                type="button"
                class="tool-pill is-accent-pill"
                onClick={() => startCanvasStudySession()}
                title="Direkt im Canvas üben"
              >
                <IconPlay size={12} />
                <span>Im Canvas üben ({totalNoteOcclusions()})</span>
              </button>
            </Show>
            <button
              type="button"
              class="tool-pill"
              onClick={() => selectTool('pen')}
              title="Verdecken-Werkzeug beenden und zurück zum Stift"
            >
              <IconCheck size={13} />
              <span>Fertig</span>
            </button>
          </div>
          <div class="toolbar-divider" />
        </Show>

        <Show
          when={
            tool() !== 'eraser' &&
            tool() !== 'select' &&
            tool() !== 'lasso' &&
            tool() !== 'occlusion'
          }
        >
          <div class="toolbar-group color-group">
            <Index each={colorPalette()}>
              {(swatchColor, index) => {
                const bg = () =>
                  swatchColor() === 'auto'
                    ? paperIsDark()
                      ? '#f1f5f9'
                      : '#1e293b'
                    : swatchColor();
                const label = () => getColorLabel(swatchColor());
                return (
                  <button
                    type="button"
                    class="color-swatch"
                    classList={{
                      'is-active':
                        !isEditingUnlistedTextColor() && activeSlotIndex() === index,
                      'is-auto': swatchColor() === 'auto',
                    }}
                    style={{ '--swatch-color': bg() }}
                    onClick={() => selectColorSlot(index)}
                    title={label()}
                    aria-label={`Farbe ${label()}`}
                  />
                );
              }}
            </Index>
            <ColorPickerPopover
              value={
                activeColor() === 'auto'
                  ? paperIsDark()
                    ? '#f1f5f9'
                    : '#1e293b'
                  : activeColor()
              }
              isCustomActive={isEditingUnlistedTextColor()}
              palette={
                tool() === 'highlighter'
                  ? 'highlighter'
                  : tool() === 'laser'
                    ? 'laser'
                    : 'ink'
              }
              title={
                tool() === 'highlighter'
                  ? 'Textmarker-Farbe ändern'
                  : tool() === 'laser'
                    ? 'Laserpointer-Farbe ändern'
                    : 'Stiftfarbe ändern'
              }
              onReset={canResetSelectedColor() ? resetSelectedColorSlot : undefined}
              resetLabel={selectedSlotDefault().value === 'auto' ? 'Auto' : 'Standard'}
              resetTitle={`Ausgewählte Farbe auf ${selectedSlotDefault().label} zurücksetzen`}
              onOpen={() => {
                setPenMenuOpen(false);
                setLassoMenuOpen(false);
                setShapeMenuOpen(false);
                setLaserMenuOpen(false);
                setMoreToolsMenuOpen(false);
                setPaperMenuOpen(false);
                setSizeMenuOpen(false);
              }}
              onChange={(hex) => replaceSelectedColorFromPicker(hex)}
            />
          </div>
          <div class="toolbar-divider" />
        </Show>

        <Show when={tool() !== 'select' && tool() !== 'lasso' && tool() !== 'occlusion'}>
          <div class="toolbar-group size-group">
            <Show
              when={
                tool() !== 'highlighter' &&
                tool() !== 'eraser' &&
                tool() !== 'text' &&
                tool() !== 'scribble'
              }
            >
              <For each={activeSizePresets()}>
                {(preset) => (
                  <button
                    type="button"
                    class="size-dot-btn"
                    classList={{
                      'is-active':
                        Math.abs(activeWidth() - preset.value) <
                        (tool() === 'laser' ? 1.2 : 0.45),
                    }}
                    onClick={() => setActiveWidth(preset.value)}
                    title={
                      tool() === 'laser'
                        ? `Lasergröße ${preset.label}`
                        : `Strichstärke ${preset.label} (${preset.value} px)`
                    }
                  >
                    <span
                      class="size-dot"
                      style={{
                        width: `${Math.min(13, tool() === 'laser' ? 3 + preset.value * 0.42 : 3 + preset.value * 0.72)}px`,
                        height: `${Math.min(13, tool() === 'laser' ? 3 + preset.value * 0.42 : 3 + preset.value * 0.72)}px`,
                      }}
                    />
                  </button>
                )}
              </For>
            </Show>
            <Show when={tool() === 'text' || tool() === 'scribble'}>
              <span class="toolbar-mini-label">{Math.round(activeWidth())}px</span>
            </Show>
            <input
              type="range"
              class="width-slider"
              classList={{
                'has-dot-presets':
                  tool() !== 'highlighter' &&
                  tool() !== 'eraser' &&
                  tool() !== 'text' &&
                  tool() !== 'scribble',
              }}
              min={
                tool() === 'highlighter'
                  ? 12
                  : tool() === 'eraser'
                    ? 8
                    : tool() === 'laser'
                      ? 4
                      : tool() === 'text' || tool() === 'scribble'
                        ? 14
                        : tool() === 'pen'
                          ? penStyleConfig().minWidth
                          : 1
              }
              max={
                tool() === 'highlighter'
                  ? 44
                  : tool() === 'eraser'
                    ? 48
                    : tool() === 'laser'
                      ? 28
                      : tool() === 'text' || tool() === 'scribble'
                        ? 56
                        : tool() === 'pen'
                          ? penStyleConfig().maxWidth
                          : 18
              }
              step={tool() === 'pen' ? penStyleConfig().widthStep : 1}
              value={activeWidth()}
              onInput={(e) => setActiveWidth(Number(e.currentTarget.value))}
              title={
                tool() === 'text' || tool() === 'scribble'
                  ? `Schriftgröße: ${activeWidth()}px`
                  : `Größe: ${Math.round(activeWidth() * 10) / 10}px`
              }
              aria-label={
                tool() === 'text' || tool() === 'scribble' ? 'Schriftgröße' : 'Strichstärke'
              }
            />
          </div>
        </Show>
      </div>

      {/* Floating Paper / Background Popover (triggered from Quick Menu) */}
      <Show when={paperMenuOpen()}>
        <div class="floating-size-popover-anchor" ref={paperMenuRef}>
          <div
            class="paper-popover is-floating"
            role="dialog"
            aria-label="Hintergrund konfigurieren"
          >
            <div class="paper-popover-header">
              <span>Hintergrund ({page()?.title})</span>
              <button
                type="button"
                class="icon-btn-xs"
                onClick={() => setPaperMenuOpen(false)}
                aria-label="Schließen"
              >
                <IconX size={14} />
              </button>
            </div>

            <div class="paper-section">
              <div class="paper-section-label">Muster</div>
              <div class="pattern-pills">
                <For each={PATTERN_OPTIONS}>
                  {(opt) => (
                    <button
                      type="button"
                      class="pattern-pill"
                      classList={{ 'is-active': paperConfig().pattern === opt.value }}
                      onClick={() =>
                        props.store.updatePaperConfig({ pattern: opt.value })
                      }
                    >
                      {opt.label}
                    </button>
                  )}
                </For>
              </div>
            </div>

            <div class="paper-section">
              <div class="paper-section-label">Papier-Vorlagen</div>
              <div class="preset-grid">
                <For each={PAPER_PRESETS}>
                  {(preset) => {
                    const isSelected = () =>
                      paperConfig().backgroundColor.toLowerCase() ===
                      preset.previewBg.toLowerCase();
                    return (
                      <button
                        type="button"
                        class="preset-card"
                        classList={{ 'is-active': isSelected() }}
                        onClick={() => props.store.updatePaperConfig(preset.config)}
                        title={preset.label}
                      >
                        <span
                          class="preset-thumb"
                          style={{
                            '--preset-bg': preset.previewBg,
                            '--preset-line': preset.previewLine,
                          }}
                        />
                        <span class="preset-label">{preset.label}</span>
                      </button>
                    );
                  }}
                </For>
              </div>
            </div>

            <div class="paper-section paper-color-row">
              <div class="paper-color-col">
                <div class="paper-section-label">Papierfarbe</div>
                <div class="paper-color-controls">
                  <ColorPickerPopover
                    variant="pill"
                    palette="paper"
                    title="Papierfarbe wählen"
                    value={resolvedPaperBg()}
                    onChange={(hex) =>
                      props.store.updatePaperConfig({
                        backgroundColor: hex,
                      })
                    }
                  />
                  <button
                    type="button"
                    class="mini-reset-btn"
                    onClick={() =>
                      props.store.updatePaperConfig({ backgroundColor: 'theme' })
                    }
                    title="An App-Theme anpassen"
                  >
                    Theme
                  </button>
                </div>
              </div>

              <Show when={paperConfig().pattern !== 'blank'}>
                <div class="paper-color-col">
                  <div class="paper-section-label">Linienfarbe</div>
                  <div class="line-swatches">
                    <For each={LINE_COLOR_SWATCHES}>
                      {(sw) => (
                        <button
                          type="button"
                          class="mini-swatch"
                          classList={{
                            'is-active': paperConfig().lineColor === sw.value,
                            'is-auto-swatch': sw.value === 'auto',
                          }}
                          style={{
                            background:
                              sw.value === 'auto'
                                ? 'linear-gradient(135deg, #64748b 50%, #e2e8f0 50%)'
                                : sw.value,
                          }}
                          onClick={() =>
                            props.store.updatePaperConfig({ lineColor: sw.value })
                          }
                          title={sw.label}
                        />
                      )}
                    </For>
                    <ColorPickerPopover
                      size="sm"
                      palette="ink"
                      title="Eigene Linienfarbe"
                      value={
                        paperConfig().lineColor === 'auto'
                          ? '#64748b'
                          : paperConfig().lineColor
                      }
                      isCustomActive={
                        !LINE_COLOR_SWATCHES.some(
                          (sw) =>
                            sw.value.toLowerCase() ===
                            paperConfig().lineColor.toLowerCase()
                        )
                      }
                      onChange={(hex) =>
                        props.store.updatePaperConfig({
                          lineColor: hex,
                        })
                      }
                    />
                  </div>
                </div>
              </Show>
            </div>

            <Show when={paperConfig().pattern !== 'blank'}>
              <div class="paper-section">
                <div class="paper-slider-head">
                  <span class="paper-section-label">
                    {paperConfig().pattern === 'lined'
                      ? 'Zeilenabstand'
                      : paperConfig().pattern === 'grid'
                        ? 'Kästchengröße'
                        : 'Punktabstand'}
                  </span>
                  <span class="paper-slider-val">{paperConfig().spacing} px</span>
                </div>
                <input
                  type="range"
                  class="paper-range"
                  min={18}
                  max={64}
                  step={2}
                  value={paperConfig().spacing}
                  onInput={(e) =>
                    props.store.updatePaperConfig({
                      spacing: Number(e.currentTarget.value),
                    })
                  }
                />
                <div class="spacing-presets">
                  <button
                    type="button"
                    class="mini-reset-btn"
                    onClick={() => props.store.updatePaperConfig({ spacing: 24 })}
                  >
                    Eng (24)
                  </button>
                  <button
                    type="button"
                    class="mini-reset-btn"
                    onClick={() => props.store.updatePaperConfig({ spacing: 34 })}
                  >
                    Standard (34)
                  </button>
                  <button
                    type="button"
                    class="mini-reset-btn"
                    onClick={() => props.store.updatePaperConfig({ spacing: 48 })}
                  >
                    Groß (48)
                  </button>
                </div>
              </div>

              <div class="paper-section">
                <div class="paper-slider-head">
                  <span class="paper-section-label">Linien-Intensität</span>
                  <span class="paper-slider-val">
                    {Math.round(paperConfig().lineOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  class="paper-range"
                  min={0.08}
                  max={0.75}
                  step={0.02}
                  value={paperConfig().lineOpacity}
                  onInput={(e) =>
                    props.store.updatePaperConfig({
                      lineOpacity: Number(e.currentTarget.value),
                    })
                  }
                />
              </div>
            </Show>

            <label class="paper-toggle-row">
              <span>Seitenrand (Randlinie) anzeigen</span>
              <input
                type="checkbox"
                checked={paperConfig().showMargin}
                onChange={(e) =>
                  props.store.updatePaperConfig({
                    showMargin: e.currentTarget.checked,
                  })
                }
              />
            </label>

            <Show when={page()?.backgroundImage}>
              {(bg) => (
                <div class="paper-section paper-bg-img-section">
                  <div class="paper-slider-head">
                    <span class="paper-section-label">
                      {bg().sourceType === 'pdf' ? 'PDF-Hintergrund' : 'Bild-Hintergrund'}
                    </span>
                    <span class="paper-slider-val">
                      {Math.round((bg().opacity ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    class="paper-range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={bg().opacity ?? 1}
                    onInput={(e) => {
                      const currId = page()?.id;
                      if (currId) {
                        props.store.updatePageBackgroundImage(currId, {
                          opacity: Number(e.currentTarget.value),
                        });
                      }
                    }}
                  />
                  <button
                    type="button"
                    class="mini-reset-btn is-danger-outline"
                    onClick={() => {
                      const currId = page()?.id;
                      if (currId) {
                        props.store.updatePageBackgroundImage(currId, null);
                        props.store.showToast('Seiten-Hintergrundbild entfernt');
                      }
                    }}
                  >
                    Hintergrundbild entfernen
                  </button>
                </div>
              )}
            </Show>
          </div>
        </div>
      </Show>

      {/* Floating Page Format Popover (triggered from Quick Menu or Sheet Header dimension pill) */}
      <Show when={!isInfiniteMode() && sizeMenuOpen() && page()}>
        {(currPage) => (
          <div class="floating-size-popover-anchor" ref={sizeMenuRef}>
            <div
              class="paper-popover size-popover is-floating"
              role="dialog"
              aria-label="Seitengröße konfigurieren"
            >
              <div class="paper-popover-header">
                <span>Seitenformat (Seite {pageIndex() + 1})</span>
                <button
                  type="button"
                  class="icon-btn-xs"
                  onClick={() => setSizeMenuOpen(false)}
                  aria-label="Schließen"
                >
                  <IconX size={14} />
                </button>
              </div>

              <div class="paper-section">
                <div class="paper-section-label">Seitenname</div>
                <input
                  type="text"
                  class="size-title-input"
                  value={currPage().title}
                  onInput={(e) =>
                    props.store.updatePageProperties(currPage().id, {
                      title: e.currentTarget.value,
                    })
                  }
                  placeholder={`Seite ${pageIndex() + 1}`}
                />
              </div>

              <div class="paper-section">
                <div class="paper-section-label">Individuelle Maße (px)</div>
                <div class="dim-inputs">
                  <label class="dim-field" title="Breite in Pixel">
                    <span>B</span>
                    <input
                      type="number"
                      min={MIN_PAGE_DIMENSION}
                      max={MAX_PAGE_WIDTH}
                      step={10}
                      value={currPage().width}
                      onChange={(e) =>
                        props.store.updatePageProperties(currPage().id, {
                          width: Number(e.currentTarget.value),
                        })
                      }
                    />
                  </label>
                  <span class="dim-x">×</span>
                  <label class="dim-field" title="Höhe in Pixel">
                    <span>H</span>
                    <input
                      type="number"
                      min={MIN_PAGE_DIMENSION}
                      max={MAX_PAGE_HEIGHT}
                      step={10}
                      value={currPage().height}
                      onChange={(e) =>
                        props.store.updatePageProperties(currPage().id, {
                          height: Number(e.currentTarget.value),
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    class="tool-btn"
                    onClick={() =>
                      props.store.updatePageProperties(currPage().id, {
                        width: currPage().height,
                        height: currPage().width,
                      })
                    }
                    title="Breite & Höhe tauschen (Hoch-/Querformat)"
                  >
                    <IconSwap size={14} />
                  </button>
                </div>
              </div>

              <div class="paper-section">
                <div class="paper-section-label">Format-Vorlagen</div>
                <div class="size-preset-grid">
                  <For each={PAGE_SIZE_PRESETS}>
                    {(preset) => {
                      const isMatch = () =>
                        currPage().width === preset.width &&
                        currPage().height === preset.height;
                      return (
                        <button
                          type="button"
                          class="size-preset-btn"
                          classList={{ 'is-active': isMatch() }}
                          onClick={() =>
                            props.store.updatePageProperties(currPage().id, {
                              width: preset.width,
                              height: preset.height,
                            })
                          }
                        >
                          <span class="sp-name">{preset.shortLabel}</span>
                          <span class="sp-dims">
                            {preset.width} × {preset.height}
                          </span>
                        </button>
                      );
                    }}
                  </For>
                </div>
              </div>
            </div>
          </div>
        )}
      </Show>

      {/* Inline Direct-in-Canvas Study & Compare Bar (no separate flashcard screen!) */}
      <Show when={occlusionDisplayMode() === 'study' && totalNoteOcclusions() > 0}>
        <div class="canvas-study-bar" role="region" aria-label="Direkt im Canvas lernen">
          <div class="csb-group">
            {/* Instant vs. Deferred ("Erst am Ende vergleichen") mode switch */}
            <div class="occ-mode-switch csb-mode-switch" role="group" aria-label="Vergleichsmodus">
              <button
                type="button"
                class="occ-mode-btn"
                classList={{ 'is-active': studyCompareMode() === 'instant' }}
                onClick={() =>
                  startCanvasStudySession({ compareMode: 'instant', clearInk: false })
                }
                title="Sofort vergleichen: Jede Stelle einzeln aufdecken & prüfen"
              >
                Sofort
              </button>
              <button
                type="button"
                class="occ-mode-btn"
                classList={{ 'is-active': studyCompareMode() === 'deferred' }}
                onClick={() =>
                  startCanvasStudySession({ compareMode: 'deferred', clearInk: true })
                }
                title="Erst am Ende vergleichen: Alle Antworten erst einzeichnen, am Ende komplett aufdecken & abgleichen"
              >
                Erst am Ende
              </button>
            </div>

            {/* Bidirectional pair direction (A→B / B→A / Alle) */}
            <Show when={hasNotePairs()}>
              <div class="occ-mode-switch" role="group" aria-label="Paar-Richtung">
                <button
                  type="button"
                  class="occ-mode-btn"
                  classList={{ 'is-active': studyPairDirection() === 'ab' }}
                  onClick={() => startCanvasStudySession({ pairDir: 'ab', clearInk: true })}
                  title="A gegeben → B verdeckt"
                >
                  A → B
                </button>
                <button
                  type="button"
                  class="occ-mode-btn"
                  classList={{ 'is-active': studyPairDirection() === 'ba' }}
                  onClick={() => startCanvasStudySession({ pairDir: 'ba', clearInk: true })}
                  title="B gegeben → A verdeckt (Rückrichtung)"
                >
                  B → A
                </button>
                <button
                  type="button"
                  class="occ-mode-btn"
                  classList={{ 'is-active': studyPairDirection() === 'both' }}
                  onClick={() => startCanvasStudySession({ pairDir: 'both', clearInk: true })}
                  title="Alle Stellen gleichzeitig verdecken"
                >
                  Alle
                </button>
              </div>
            </Show>
          </div>

          {/* Center Phase / Compare Controls */}
          <div class="csb-group csb-center">
            <Show
              when={studyCompareMode() === 'deferred' && deferredPhase() === 'answering'}
              fallback={
                <>
                  {/* Spot stepper (scrolls/focuses each spot directly in the Canvas) */}
                  <div class="csb-stepper">
                    <button
                      type="button"
                      class="tool-btn csb-step-btn"
                      disabled={studyTargetEntries().length === 0}
                      onClick={() => stepStudyFocus(-1)}
                      title="Vorherige Stelle im Canvas anzeigen"
                      aria-label="Vorherige Stelle"
                    >
                      <IconChevronLeft size={14} />
                    </button>
                    <span class="csb-step-count">
                      {studyFocusIndex() >= 0
                        ? `${studyFocusIndex() + 1} / ${studyTargetEntries().length}`
                        : `${studyTargetEntries().length} Stellen`}
                    </span>
                    <button
                      type="button"
                      class="tool-btn csb-step-btn"
                      disabled={studyTargetEntries().length === 0}
                      onClick={() => stepStudyFocus(1)}
                      title="Nächste Stelle im Canvas anzeigen"
                      aria-label="Nächste Stelle"
                    >
                      <IconChevronRight size={14} />
                    </button>
                  </div>

                  {/* Quick overlay vs. solution-only blink toggle */}
                  <Show when={occlusionPracticeHasStrokes()}>
                    <button
                      type="button"
                      class="csb-pill"
                      classList={{ 'is-active': showPracticeStrokes() }}
                      onClick={() => setShowPracticeStrokes((v) => !v)}
                      title={
                        showPracticeStrokes()
                          ? 'Zeichnung ausblenden, um nur die Originallösung zu sehen'
                          : 'Deine Zeichnung wieder über der Lösung einblenden'
                      }
                    >
                      <Show when={showPracticeStrokes()} fallback={<IconEyeOff size={12} />}>
                        <IconEye size={12} />
                      </Show>
                      <span>{showPracticeStrokes() ? 'Überlagert' : 'Nur Lösung'}</span>
                    </button>
                  </Show>

                  {/* Instant mode: Reveal/Hide all button */}
                  <Show when={studyCompareMode() === 'instant'}>
                    <button
                      type="button"
                      class="csb-pill"
                      onClick={toggleRevealAllOcclusions}
                    >
                      <Show when={allOcclusionsRevealed()} fallback={<IconEye size={12} />}>
                        <IconEyeOff size={12} />
                      </Show>
                      <span>{allOcclusionsRevealed() ? 'Alle zudecken' : 'Alle aufdecken'}</span>
                    </button>
                  </Show>

                  {/* Score & Retry Missed */}
                  <Show when={studyGradeStats().graded > 0}>
                    <span class="csb-score-badge">
                      {studyGradeStats().correct}/{studyGradeStats().total} richtig
                    </span>
                  </Show>

                  <Show when={studyGradeStats().wrong > 0}>
                    <button
                      type="button"
                      class="csb-pill is-retry"
                      onClick={retryWrongOcclusions}
                      title="Nur die als falsch markierten Stellen erneut verdecken & üben"
                    >
                      <IconRotateCcw size={12} />
                      <span>Falsche nochmal ({studyGradeStats().wrong})</span>
                    </button>
                  </Show>

                  {/* Bidirectional quick flip after comparing */}
                  <Show
                    when={
                      studyCompareMode() === 'deferred' &&
                      hasNotePairs() &&
                      studyPairDirection() !== 'both'
                    }
                  >
                    <button
                      type="button"
                      class="csb-pill is-bi-flip"
                      onClick={() =>
                        startCanvasStudySession({
                          pairDir: studyPairDirection() === 'ab' ? 'ba' : 'ab',
                          clearInk: true,
                        })
                      }
                      title="Gegenrichtung der beidseitigen Paare direkt üben"
                    >
                      <IconBidirectional size={12} />
                      <span>
                        {studyPairDirection() === 'ab' ? 'Jetzt B → A' : 'Jetzt A → B'}
                      </span>
                    </button>
                  </Show>

                  <Show when={studyCompareMode() === 'deferred'}>
                    <button
                      type="button"
                      class="csb-pill"
                      onClick={() => startCanvasStudySession({ clearInk: true })}
                      title="Neuer Durchgang (alles verdecken & Tinte leeren)"
                    >
                      <IconRotateCcw size={12} />
                      <span class="hide-compact">Neu</span>
                    </button>
                  </Show>
                </>
              }
            >
              {/* Deferred Answering Phase (Exam Mode: All hidden until done!) */}
              <span class="csb-exam-status">
                Zeichne deine Antworten ein · <strong>{studyTargetEntries().length}</strong>{' '}
                {studyTargetEntries().length === 1 ? 'Stelle' : 'Stellen'} verdeckt
              </span>
              <button
                type="button"
                class="btn-primary csb-finish-btn"
                onClick={finishDeferredAndCompare}
                title="Alle verdeckten Stellen aufdecken und mit deinen Zeichnungen vergleichen"
              >
                <IconCheck size={14} />
                <span>Fertig → Vergleichen</span>
              </button>
            </Show>
          </div>

          {/* Right: Practice Pen Toggle, Clear Ink, Exit */}
          <div class="csb-group">
            <button
              type="button"
              class="csb-pill"
              classList={{ 'is-active': occlusionPracticeDraw() }}
              onClick={() => setOcclusionPracticeDraw((v) => !v)}
              title={
                occlusionPracticeDraw()
                  ? 'Übungs-Stift aktiv (verändert Originalnotiz nicht)'
                  : 'Übungs-Stift einschalten'
              }
            >
              <IconPen size={12} />
              <span class="hide-compact">Stift</span>
            </button>

            <Show when={occlusionPracticeHasStrokes()}>
              <button
                type="button"
                class="tool-btn is-danger-hover csb-step-btn"
                onClick={() => {
                  setOcclusionPracticeClearToken((n) => n + 1);
                  setOcclusionPracticeHasStrokes(false);
                }}
                title="Übungs-Zeichnung leeren"
                aria-label="Übungs-Zeichnung leeren"
              >
                <IconTrash size={13} />
              </button>
            </Show>

            <button
              type="button"
              class="tool-btn csb-step-btn"
              onClick={() => setOcclusionDisplayMode('edit')}
              title="Im-Canvas-Üben beenden (Originalnotiz bleibt unverändert)"
              aria-label="Üben beenden"
            >
              <IconX size={14} />
            </button>
          </div>
        </div>
      </Show>

      {/* Main Canvas Area + Optional Vertical Right-Docked Page Overview Rail */}
      <div class="canvas-body-row">
      <div ref={stageWrapperRef} class="canvas-stage-wrapper">
      <Show
        when={!isInfiniteMode()}
        fallback={
          <Show when={page()}>
            {(currPage) => (
              <InfiniteCanvasView
                store={props.store}
                pageId={currPage().id}
                tool={tool()}
                penStyle={penStyle()}
                fountainNibAngle={fountainNibAngle()}
                fountainFlatness={fountainFlatness()}
                brushDynamics={brushDynamics()}
                penColor={penColor()}
                highlighterColor={highlighterColor()}
                penWidth={penWidth()}
                shapeWidth={shapeWidth()}
                shapeFill={shapeFill()}
                shapeSnapToOthers={shapeSnapToOthers()}
                drawAndHoldShapes={drawAndHoldShapes()}
                highlighterWidth={highlighterWidth()}
                eraserSize={eraserSize()}
                laserMode={laserMode()}
                laserColor={laserColor()}
                laserSize={laserSize()}
                laserFade={laserFade()}
                textFontSize={textFontSize()}
                textFontFamily={textFontFamily()}
                textBold={textBold()}
                stylusOnly={stylusOnly()}
                oneFingerScroll={oneFingerScroll()}
                pinchZoomEnabled={pinchZoomEnabled()}
                scrollMomentum={scrollMomentum()}
                palmSensitivity={palmSensitivity()}
                stabilization={stabilization()}
                pressureSensitivity={pressureSensitivity()}
                editingText={editingText()}
                selectedImage={selectedImage()}
                lassoSelection={lassoSelection()}
                lassoLayers={lassoLayers()}
                pdfLassoSelection={pdfLassoSelection()}
                occlusionDisplayMode={occlusionDisplayMode()}
                selectedOcclusion={selectedOcclusion()}
                revealedOcclusionIds={revealedOcclusionIds()}
                occlusionPracticeActive={occlusionPracticeDraw()}
                occlusionPracticeClearToken={occlusionPracticeClearToken()}
                occlusionShowPracticeStrokes={showPracticeStrokes()}
                occlusionAllowIndividualPeek={studyAllowIndividualPeek()}
                occlusionStudyPromptIds={studyPromptIds()}
                occlusionStudyActiveTargetIds={studyActiveTargetIds()}
                occlusionStudyFocusedId={studyFocusedId()}
                occlusionStudyGrades={studyGrades()}
                onGradeOcclusion={handleGradeOcclusion}
                onSetSelectedOcclusion={setSelectedOcclusion}
                onToggleRevealOcclusion={toggleRevealOcclusion}
                onOcclusionPracticeHasStrokesChange={setOcclusionPracticeHasStrokes}
                onPointerTypeChange={handlePointerTypeDetected}
                onZoomChange={setInfiniteZoom}
                onSetEditingText={setEditingText}
                onCommitEditingText={commitEditingText}
                onExitScribble={() => exitScribbleMode()}
                onSetSelectedImage={setSelectedImage}
                onSetLassoSelection={setLassoSelection}
                onSetPdfLassoSelection={setPdfLassoSelection}
                onCopyPdfLassoText={handleCopyPdfLassoText}
                onDuplicatePdfLassoAsText={handleDuplicatePdfLassoAsText}
                onInsertPdfLassoAsText={handleInsertPdfLassoAsText}
                onSwitchPdfLassoToBackground={handleSwitchPdfLassoToBackground}
                onStyleLassoTexts={handleStyleLassoTexts}
                onCopyLasso={handleLassoCopy}
                onCutLasso={handleLassoCut}
                onDuplicateLasso={handleLassoDuplicate}
                onRecolorLasso={handleLassoRecolor}
                onDeleteLasso={handleLassoDelete}
                onSyncTextStyle={(patch) => {
                  if (patch.fontSize !== undefined) setTextFontSize(patch.fontSize);
                  if (patch.fontFamily !== undefined) setTextFontFamily(patch.fontFamily);
                  if (patch.bold !== undefined) setTextBold(patch.bold);
                }}
                onImportFilesAt={(targetId, files, dropPt) => {
                  void importImagesToPage(targetId, files, dropPt);
                }}
                onImportPagesFiles={(files) => {
                  void handleImportFilesAsPages(files);
                }}
                registerHandle={(h) => {
                  infiniteHandle = h;
                }}
                rulerAdapter={rulerAdapter}
                exportRegionActive={isPickingExportRegion()}
                exportRegion={infiniteExportRegion()}
                onExportRegionChange={(rect) => setInfiniteExportRegion(rect)}
                onConfirmExportRegion={(rect) => {
                  setInfiniteExportRegion(rect);
                  setIsPickingExportRegion(false);
                  openExportDialog('region');
                }}
                onCancelExportRegion={() => {
                  setInfiniteExportRegion(exportRegionBackupBeforePick);
                  setIsPickingExportRegion(false);
                  openExportDialog(exportRegionBackupBeforePick ? 'region' : 'viewport');
                }}
              />
            )}
          </Show>
        }
      >
        <div
          ref={(el) => {
            viewportRef = el;
            setViewportEl(el);
          }}
          class="canvas-viewport continuous-viewport"
          onScroll={handleViewportScroll}
          onPointerDown={(e) => {
            if (
              e.target === viewportRef ||
              e.target === scrollContentRef ||
              e.target === zoomStageRef
            ) {
              if (editingText()) commitEditingText();
              if (selectedImage()) setSelectedImage(null);
              if (lassoSelection()) setLassoSelection(null);
              if (pdfLassoSelection()) setPdfLassoSelection(null);
            }
          }}
        >
        <div
          ref={scrollContentRef}
          class="canvas-scroll-content"
          style={{ width: stageContentWidthCss() }}
        >
          <div
            ref={zoomStageRef}
            class="canvas-zoom-stage"
            style={{ width: stageContentWidthCss() }}
          >
            <For each={visiblePageIds()}>
              {(pid, idx) => (
                <CanvasPageSheet
                  store={props.store}
                  pageId={pid}
                  pageNumber={isPresenting() ? pageIndex() + 1 : idx() + 1}
                  totalPages={pages().length}
                  cssScale={getScaleForPageId(pid)}
                  tool={tool()}
                  penStyle={penStyle()}
                  fountainNibAngle={fountainNibAngle()}
                  fountainFlatness={fountainFlatness()}
                  brushDynamics={brushDynamics()}
                  penColor={penColor()}
                  highlighterColor={highlighterColor()}
                  penWidth={penWidth()}
                  shapeWidth={shapeWidth()}
                  shapeFill={shapeFill()}
                  shapeSnapToOthers={shapeSnapToOthers()}
                  drawAndHoldShapes={drawAndHoldShapes()}
                  highlighterWidth={highlighterWidth()}
                  eraserSize={eraserSize()}
                  laserMode={laserMode()}
                  laserColor={laserColor()}
                  laserSize={laserSize()}
                  laserFade={laserFade()}
                  textFontSize={textFontSize()}
                  textFontFamily={textFontFamily()}
                  textBold={textBold()}
                  stylusOnly={stylusOnly()}
                  stabilization={stabilization()}
                  pressureSensitivity={pressureSensitivity()}
                  palmRadiusLimit={palmProfile().pointerWidth}
                  showSheetHeader={showSheetHeaders() && !isPresenting()}
                  editingText={editingText()}
                  selectedImage={selectedImage()}
                  lassoSelection={lassoSelection()}
                  lassoLayers={lassoLayers()}
                  pdfLassoSelection={pdfLassoSelection()}
                  occlusionDisplayMode={occlusionDisplayMode()}
                  selectedOcclusion={selectedOcclusion()}
                  revealedOcclusionIds={revealedOcclusionIds()}
                  occlusionPracticeActive={occlusionPracticeDraw()}
                  occlusionPracticeClearToken={occlusionPracticeClearToken()}
                  occlusionShowPracticeStrokes={showPracticeStrokes()}
                  occlusionAllowIndividualPeek={studyAllowIndividualPeek()}
                  occlusionStudyPromptIds={studyPromptIds()}
                  occlusionStudyActiveTargetIds={studyActiveTargetIds()}
                  occlusionStudyFocusedId={studyFocusedId()}
                  occlusionStudyGrades={studyGrades()}
                  onGradeOcclusion={handleGradeOcclusion}
                  onSetSelectedOcclusion={setSelectedOcclusion}
                  onToggleRevealOcclusion={toggleRevealOcclusion}
                  onOcclusionPracticeHasStrokesChange={setOcclusionPracticeHasStrokes}
                  onPointerTypeChange={handlePointerTypeDetected}
                  onPenPointerDown={() => penContactNotifier?.()}
                  onSetEditingText={setEditingText}
                  onCommitEditingText={commitEditingText}
                  onExitScribble={() => exitScribbleMode()}
                  onSetSelectedImage={setSelectedImage}
                  onSetLassoSelection={setLassoSelection}
                  onSetPdfLassoSelection={setPdfLassoSelection}
                  onCopyPdfLassoText={handleCopyPdfLassoText}
                  onDuplicatePdfLassoAsText={handleDuplicatePdfLassoAsText}
                  onInsertPdfLassoAsText={handleInsertPdfLassoAsText}
                  onSwitchPdfLassoToBackground={handleSwitchPdfLassoToBackground}
                  onStyleLassoTexts={handleStyleLassoTexts}
                  onCopyLasso={handleLassoCopy}
                  onCutLasso={handleLassoCut}
                  onDuplicateLasso={handleLassoDuplicate}
                  onRecolorLasso={handleLassoRecolor}
                  onDeleteLasso={handleLassoDelete}
                  onSyncTextStyle={(patch) => {
                    if (patch.fontSize !== undefined) setTextFontSize(patch.fontSize);
                    if (patch.fontFamily !== undefined) setTextFontFamily(patch.fontFamily);
                    if (patch.bold !== undefined) setTextBold(patch.bold);
                  }}
                  onOpenSizeMenu={(targetId) => {
                    props.store.setActivePage(targetId);
                    setPenMenuOpen(false);
                    setShapeMenuOpen(false);
                    setLaserMenuOpen(false);
                    setMoreToolsMenuOpen(false);
                    setPaperMenuOpen(false);
                    setSizeMenuOpen(true);
                  }}
                  onImportFilesAt={(targetId, files, dropPt) => {
                    void importImagesToPage(targetId, files, dropPt);
                  }}
                  onImportPagesFiles={(files) => {
                    void handleImportFilesAsPages(files);
                  }}
                  registerElement={registerPageElement}
                  registerTouchAbort={registerTouchAbort}
                  rulerAdapter={rulerAdapter}
                />
              )}
            </For>

            {/* Continuous Bottom Page Appender */}
            <div class="continuous-append-bar">
              <span class="cab-label">Neue Seite anhängen:</span>
              <div class="cab-actions">
                <For each={QUICK_APPEND_PRESETS}>
                  {(preset) => (
                    <button
                      type="button"
                      class="btn-extend-canvas"
                      onClick={() =>
                        handleAppendPage({
                          width: preset.width,
                          height: preset.height,
                        })
                      }
                      title={`${preset.label} (${preset.width} × ${preset.height} px)`}
                    >
                      <IconPlus size={13} />
                      <span>{preset.label}</span>
                    </button>
                  )}
                </For>
                <button
                  type="button"
                  class="btn-extend-canvas"
                  onClick={() => pageImportInputRef?.click()}
                  title="PDF oder Bilder als neue Seiten importieren"
                >
                  <IconFileUp size={13} />
                  <span>PDF / Bild als Seite</span>
                </button>
                <button
                  type="button"
                  class="btn-extend-canvas is-accent-btn"
                  onClick={() => {
                    setOverviewAutoCreator(true);
                    setOverviewOpen(true);
                  }}
                  title="Benutzerdefinierte Breite & Höhe in der Seitenübersicht wählen"
                >
                  <IconRuler size={13} />
                  <span>Eigenes Format…</span>
                </button>
              </div>
            </div>
          </div>
        </div>
        </div>
      </Show>

      {/* Floating Hideable Presentation HUD ("Nur Seite" mode for Apple TV / AirPlay Mirroring) */}
      <Show when={isPresenting()}>
        <Show
          when={!presentHudHidden()}
          fallback={
            <button
              type="button"
              class="present-reveal-trigger"
              onClick={() => setPresentHudHidden(false)}
              title="Präsentations-Steuerung einblenden (Taste H)"
              aria-label="Präsentations-Steuerung einblenden"
            >
              <IconEye size={14} />
            </button>
          }
        >
          <div
            class="present-hud"
            style={{ '--laser-accent': laserColor() }}
            role="toolbar"
            aria-label="Präsentations-Steuerung"
          >
            <div class="present-hud-group">
              <button
                type="button"
                class="present-hud-btn is-laser"
                classList={{ 'is-active': tool() === 'laser' && laserMode() === 'dot' }}
                onClick={() => selectLaserMode('dot')}
                title="Laserpointer: Punkt (Taste L)"
                aria-label="Laserpointer Punkt"
              >
                <IconLaserDot size={16} />
              </button>
              <button
                type="button"
                class="present-hud-btn is-laser"
                classList={{ 'is-active': tool() === 'laser' && laserMode() === 'line' }}
                onClick={() => selectLaserMode('line')}
                title="Laserpointer: Linie (Taste L)"
                aria-label="Laserpointer Linie"
              >
                <IconLaserLine size={16} />
              </button>
              <button
                type="button"
                class="present-hud-btn"
                classList={{ 'is-active': tool() === 'pen' }}
                onClick={() => selectTool('pen')}
                title="Stift"
                aria-label="Stift"
              >
                <IconPen size={15} />
              </button>
              <button
                type="button"
                class="present-hud-btn"
                classList={{ 'is-active': tool() === 'highlighter' }}
                onClick={() => selectTool('highlighter')}
                title="Textmarker"
                aria-label="Textmarker"
              >
                <IconHighlighter size={15} />
              </button>
              <button
                type="button"
                class="present-hud-btn"
                classList={{ 'is-active': tool() === 'eraser' }}
                onClick={() => selectTool('eraser')}
                title="Radierer"
                aria-label="Radierer"
              >
                <IconEraser size={15} />
              </button>

              <Show
                when={
                  tool() === 'laser' || tool() === 'pen' || tool() === 'highlighter'
                }
              >
                <div class="present-hud-color">
                  <ColorPickerPopover
                    size="sm"
                    value={
                      activeColor() === 'auto'
                        ? paperIsDark()
                          ? '#f1f5f9'
                          : '#1e293b'
                        : activeColor()
                    }
                    palette={
                      tool() === 'highlighter'
                        ? 'highlighter'
                        : tool() === 'laser'
                          ? 'laser'
                          : 'ink'
                    }
                    title="Farbe wählen"
                    onChange={(hex) => replaceSelectedColorFromPicker(hex)}
                  />
                </div>
              </Show>

              <button
                type="button"
                class="present-hud-btn"
                disabled={!props.store.canUndo()}
                onClick={() => props.store.undoCanvas()}
                title="Rückgängig (Strg+Z)"
                aria-label="Rückgängig"
              >
                <IconUndo size={15} />
              </button>
            </div>

            <Show when={!isInfiniteMode() && pages().length > 1}>
              <span class="present-hud-sep" aria-hidden="true" />
              <div class="present-hud-group present-hud-nav">
                <button
                  type="button"
                  class="present-hud-btn"
                  disabled={pageIndex() <= 0}
                  onClick={() => goToAdjacentPage(-1)}
                  title="Vorherige Seite (←)"
                  aria-label="Vorherige Seite"
                >
                  <IconChevronLeft size={16} />
                </button>
                <span class="present-hud-page">
                  {pageIndex() + 1} / {pages().length}
                </span>
                <button
                  type="button"
                  class="present-hud-btn"
                  disabled={pageIndex() >= pages().length - 1}
                  onClick={() => goToAdjacentPage(1)}
                  title="Nächste Seite (→)"
                  aria-label="Nächste Seite"
                >
                  <IconChevronRight size={16} />
                </button>
              </div>
            </Show>

            <Show when={isInfiniteMode()}>
              <span class="present-hud-sep" aria-hidden="true" />
              <button
                type="button"
                class="present-hud-btn"
                onClick={() => infiniteHandle?.fitToContent()}
                title="Alle Inhalte einpassen"
                aria-label="Inhalte einpassen"
              >
                <IconMaximize size={15} />
              </button>
            </Show>

            <Show when={!isInfiniteMode() && Math.abs(zoom() - 1) > 0.03}>
              <span class="present-hud-sep" aria-hidden="true" />
              <button
                type="button"
                class="present-hud-pill"
                onClick={() => {
                  setZoom(1);
                  if (viewportRef) {
                    viewportRef.scrollTop = 0;
                    viewportRef.scrollLeft = 0;
                  }
                }}
                title="Seite wieder vollständig einpassen"
              >
                {Math.round(zoom() * 100)}%
              </button>
            </Show>

            <span class="present-hud-sep" aria-hidden="true" />
            <div class="present-hud-group">
              <button
                type="button"
                class="present-hud-btn"
                onClick={() => setPresentHudHidden(true)}
                title="Steuerung komplett ausblenden (Nur Seite · Taste H)"
                aria-label="Steuerung ausblenden"
              >
                <IconEyeOff size={15} />
              </button>
              <button
                type="button"
                class="present-hud-btn is-exit"
                onClick={() => props.store.exitPresentation()}
                title="Präsentationsmodus beenden (Esc)"
                aria-label="Präsentationsmodus beenden"
              >
                <IconX size={16} />
              </button>
            </div>
          </div>
        </Show>
      </Show>

      {/* Interactive Physical Ruler Overlay (Works identically in Pages & Infinite mode) */}
      <Show when={rulerState().visible && !isPickingExportRegion()}>
        <CanvasRulerOverlay
          state={rulerState()}
          canvasScale={isInfiniteMode() ? infiniteZoom() : livePagesScale()}
          containerWidth={stageSize().width}
          containerHeight={stageSize().height}
          activeEdge={rulerActiveEdge()}
          paperIsDark={paperIsDark()}
          onUpdate={(patch) => setRulerState((prev) => ({ ...prev, ...patch }))}
          onClose={() => {
            setRulerActiveEdge(null);
            setRulerState((prev) => ({ ...prev, visible: false }));
          }}
        />
      </Show>
      </div>

      {/* Vertical Right-Docked Page Overview Sidebar (Pages Mode only) */}
      <Show when={!isInfiniteMode() && overviewOpen()}>
        <PageOverview
          store={props.store}
          initialShowCreator={overviewAutoCreator()}
          onClose={() => {
            setOverviewOpen(false);
            setOverviewAutoCreator(false);
          }}
          onSelectPage={(id) => scrollToPage(id)}
          onTriggerImportPages={() => pageImportInputRef?.click()}
        />
      </Show>
      </div>

      {/* Unified Granular Export Modal (Pages Mode & Infinite Canvas) */}
      <Show when={exportDialogOpen() && page()}>
        <CanvasExportDialog
          open={exportDialogOpen()}
          mode={canvasMode()}
          noteTitle={note()?.title ?? 'Notiz'}
          pages={pages()}
          activePage={page()!}
          activePageIndex={pageIndex()}
          theme={props.store.theme()}
          defaultScale={effSettings().pngExportScale}
          viewport={infiniteExportViewport()}
          customRegion={infiniteExportRegion()}
          initialInfiniteScope={infiniteExportScope()}
          lassoSelection={lassoSelection()}
          onClose={() => setExportDialogOpen(false)}
          onStartRegionPick={(existing) => {
            exportRegionBackupBeforePick = existing ? { ...existing } : null;
            if (existing) setInfiniteExportRegion(existing);
            setExportDialogOpen(false);
            setIsPickingExportRegion(true);
            props.store.showToast(
              'Exportbereich ziehen oder an den Griffen anpassen'
            );
          }}
          onToast={(msg) => props.store.showToast(msg)}
        />
      </Show>

      <Show when={!isInfiniteMode() && liveZoomPreview() !== null}>
        <div class="pinch-zoom-badge" aria-live="polite">
          {Math.round((liveZoomPreview() ?? zoom()) * 100)}%
        </div>
      </Show>

      <Show when={importProgress()}>
        {(status) => (
          <div class="import-progress-banner" role="status" aria-live="polite">
            <span class="import-spinner" />
            <span>{status()}</span>
          </div>
        )}
      </Show>

      <Show when={isDragOver()}>
        <div class="drop-overlay">
          <div class="drop-overlay-card">
            <IconImage size={28} />
            <span>PDF als Seiten oder Bild auf „{page()?.title}“ ablegen</span>
          </div>
        </div>
      </Show>

      <div class="pane-statusbar">
        <Show
          when={!isInfiniteMode()}
          fallback={<span>Unendlicher Canvas</span>}
        >
          <span>
            Seite {pageIndex() + 1}/{pages().length}: {page()?.title}
          </span>
          <span class="status-dot">·</span>
          <span>
            {page()?.width ?? 0} × {page()?.height ?? 0} px
          </span>
        </Show>
        <span class="status-dot">·</span>
        <span>{page()?.strokes.length ?? 0} Striche</span>
        <span class="status-dot">·</span>
        <span>{page()?.texts.length ?? 0} Texte</span>
        <Show when={(page()?.images.length ?? 0) > 0}>
          <span class="status-dot">·</span>
          <span>{page()?.images.length} Bilder</span>
        </Show>
        <span class="status-dot">·</span>
        <span class="pointer-badge" classList={{ 'is-pen': lastPointerType() === 'pen' }}>
          {tool() === 'scribble'
            ? 'Handschrift → Text (Kritzeln)'
            : tool() === 'laser'
              ? `Laserpointer (${laserMode() === 'dot' ? 'Punkt' : 'Linie'}) · ${pointerTypeLabel()}`
              : tool() === 'lasso'
                ? lassoSelection()
                  ? `Lasso · ${formatLassoCountLabel(getLassoItemCount(lassoSelection()))}`
                  : 'Lasso · Einkreisen'
                : tool() === 'pen'
                  ? `${penStyleConfig().label}${rulerState().visible ? ' · Lineal' : ''} · ${pointerTypeLabel()}`
                  : isShapeTool(tool())
                    ? `${SHAPE_TOOL_LABEL_MAP.get(tool() as ShapeTool) ?? 'Form'} · ${pointerTypeLabel()}`
                    : `${rulerState().visible ? 'Lineal · ' : ''}${pointerTypeLabel()}`}
        </span>
        <span class="status-spacer" />
        <div class="zoom-controls">
          <Show when={!isInfiniteMode()}>
            <button
              type="button"
              class="zoom-fit-btn"
              classList={{ 'is-active': fitToWidth() }}
              onClick={() => toggleFitToWidth()}
              aria-pressed={fitToWidth()}
              title={
                fitToWidth()
                  ? 'Automatisch auf Seitenbreite aktiv — zum Beenden tippen oder manuell zoomen'
                  : 'Automatisch auf Seitenbreite zoomen'
              }
            >
              <IconFitWidth size={13} />
              <span class="zoom-fit-label">Seitenbreite</span>
            </button>
            <span class="zoom-controls-sep" aria-hidden="true" />
          </Show>
          <button
            type="button"
            class="zoom-btn"
            onClick={() => {
              if (isInfiniteMode()) {
                infiniteHandle?.zoomBy(-0.15);
              } else {
                stepPagesZoom(-0.15);
              }
            }}
            title="Verkleinern"
            aria-label="Verkleinern"
          >
            <IconZoomOut size={13} />
          </button>
          <button
            type="button"
            class="zoom-value"
            onClick={() => {
              if (isInfiniteMode()) {
                infiniteHandle?.setZoom(1);
              } else {
                resetPagesZoom();
              }
            }}
            title={
              !isInfiniteMode() && fitToWidth()
                ? 'Seitenbreite beenden und auf 100 % zurücksetzen'
                : 'Zoom zurücksetzen (100 %)'
            }
          >
            {Math.round(displayedZoomPercent())}%
          </button>
          <button
            type="button"
            class="zoom-btn"
            onClick={() => {
              if (isInfiniteMode()) {
                infiniteHandle?.zoomBy(0.15);
              } else {
                stepPagesZoom(0.15);
              }
            }}
            title="Vergrößern"
            aria-label="Vergrößern"
          >
            <IconZoomIn size={13} />
          </button>
        </div>
      </div>
    </section>
  );
}

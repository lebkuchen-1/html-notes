export type DrawingTool =
  | 'select'
  | 'lasso'
  | 'pen'
  | 'scribble'
  | 'highlighter'
  | 'text'
  | 'occlusion'
  | 'eraser'
  | 'laser'
  | 'auto-shape'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'triangle';

export type StrokeTool =
  | 'pen'
  | 'highlighter'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'polygon'
  | 'curve';

export type LaserMode = 'dot' | 'line';

export type LaserFadePreset = 'short' | 'medium' | 'long';

export type PenStyle = 'ballpoint' | 'fountain' | 'brush';

export type PaperPattern = 'blank' | 'lined' | 'grid' | 'dots';

export type CanvasFontFamily = 'sans' | 'serif' | 'hand' | 'mono';

export type ViewMode = 'split' | 'text' | 'canvas';

export type ThemeMode = 'light' | 'dark';

export type StabilizationLevel = 'off' | 'light' | 'medium';

export type PalmSensitivity = 'low' | 'normal' | 'high';

export type EditorFontFamily = 'sans' | 'serif' | 'mono';

export type CanvasMode = 'pages' | 'infinite';

/** Settings that can be configured globally and optionally overridden per note */
export interface NoteLocalSettings {
  canvasMode: CanvasMode;
  stabilization: StabilizationLevel;
  pressureSensitivity: boolean;
  drawAndHoldShapes: boolean;
  stylusOnly: boolean;
  oneFingerScroll: boolean;
  palmSensitivity: PalmSensitivity;
  pinchZoomEnabled: boolean;
  scrollMomentum: boolean;
  showSheetHeaders: boolean;
  editorFontSize: number;
  editorFontFamily: EditorFontFamily;
  editorSpellCheck: boolean;
}

export interface AppSettings extends NoteLocalSettings {
  autoEnableStylusOnly: boolean;
  defaultViewMode: ViewMode;
  defaultPagePresetId: string;
  defaultPaperConfig: PaperConfig;
  pngExportScale: 1 | 2 | 3;
  autosaveDelayMs: number;
}

export interface StrokePoint {
  x: number;
  y: number;
  pressure: number;
  /** Optional relative timestamp in ms since stroke start (for velocity-aware nib/brush rendering) */
  t?: number;
}

export interface Stroke {
  id: string;
  tool: StrokeTool;
  /** Pen tip style when tool === 'pen' (undefined preserves legacy smooth pen rendering) */
  penStyle?: PenStyle;
  /** Calligraphic nib angle in degrees for fountain pen strokes (default 40° right-handed, 140° left-handed) */
  nibAngle?: number;
  /** Calligraphic nib flatness / contrast for fountain pen strokes (0 .. 0.85, default 0.52) */
  nibFlatness?: number;
  /** Dynamic pressure/taper intensity for brush pen strokes (0.5 .. 1.5, default 1.0) */
  brushDynamics?: number;
  /** Optional soft translucent fill for closed geometric shapes (rect, ellipse, closed polygon) */
  filled?: boolean;
  /** For 'polygon' strokes: true (default) closes the loop, false draws an open polyline */
  closed?: boolean;
  /** Optional rotation angle in degrees for 'ellipse' shapes (0/undefined = axis-aligned) */
  shapeRotation?: number;
  /** 'auto' adapts to the canvas background luminance; otherwise hex color */
  color: string;
  width: number;
  opacity: number;
  points: StrokePoint[];
}

export interface CanvasTextItem {
  id: string;
  x: number;
  y: number;
  text: string;
  /** 'auto' adapts to the canvas background luminance; otherwise hex color */
  color: string;
  fontSize: number;
  fontFamily: CanvasFontFamily;
  bold: boolean;
  /** Optional logical wrap width (used by Handwriting-to-Text / Scribble blocks) */
  maxWidth?: number;
}

export interface CanvasImageItem {
  id: string;
  src: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  opacity: number;
}

/** Interactive occlusion mask placed on a canvas page to hide spots for flashcards */
export interface CanvasOcclusionItem {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Accent color of the occlusion mask (hex) */
  color: string;
  /** Optional hint or short label shown on the hidden mask */
  label?: string;
  /** Optional group ID ('G1', 'G2', …) to test multiple spots together as one card */
  groupId?: string;
  /** Optional pair ID linking two spots on the same page (A ↔ B) */
  pairId?: string;
  /** Side role within a pair ('a' = Vorderseite / Gegeben, 'b' = Rückseite / Gesucht) */
  pairRole?: 'a' | 'b';
  /** When paired (pairId set), true tests BOTH A→B and B→A (RemNote bidirectional); false tests only A→B */
  bidirectional?: boolean;
}

export const OCCLUSION_COLORS = [
  '#4f46e5', // Indigo
  '#0284c7', // Sky
  '#059669', // Emerald
  '#d97706', // Amber
  '#e11d48', // Rose
  '#7c3aed', // Violet
] as const;

/** Standalone / custom flashcard attached directly to a note (in addition to Markdown & Canvas cards) */
export interface ManualFlashcard {
  id: string;
  kind: 'basic' | 'cloze';
  /** Question / Front side (or cloze text containing {{hidden}} markers when kind === 'cloze') */
  front: string;
  /** Answer / Back side (used for kind === 'basic') */
  back: string;
  /** Optional RemNote-style bidirectional flag (generates both Front→Back and Back→Front) */
  bidirectional: boolean;
  /** Optional hint displayed before revealing */
  hint?: string;
  createdAt: number;
  updatedAt: number;
}

export type FlashcardRating = 'again' | 'hard' | 'good' | 'easy';

export interface FlashcardProgress {
  cardKey: string;
  /** Timestamp (ms) when this card is next due for review */
  dueAt: number;
  /** Current SM-2 interval in days (0 = new / learning) */
  intervalDays: number;
  /** SM-2 ease factor (default 2.5, min 1.3) */
  easeFactor: number;
  /** Successful consecutive reviews */
  repetitions: number;
  /** Number of times rated 'again' */
  lapses: number;
  /** Last reviewed timestamp (ms) */
  lastReviewedAt?: number;
  /** Temporarily excluded from due review queue */
  suspended?: boolean;
}

export interface NoteImageAttachment {
  id: string;
  name: string;
  src: string;
}

export interface PaperConfig {
  pattern: PaperPattern;
  /** 'theme' uses theme default surface, or any hex color (e.g. '#fcf9f2') */
  backgroundColor: string;
  /** 'auto' derives a contrasting color from backgroundColor, or hex */
  lineColor: string;
  /** Spacing in logical px for lines, grid squares, or dots */
  spacing: number;
  /** Opacity of pattern lines/dots (0.08 .. 0.85) */
  lineOpacity: number;
  /** Classic notebook vertical margin line */
  showMargin: boolean;
}

/** Selectable/copyable text span extracted from an imported text-based PDF (logical page px) */
export interface PdfTextSpan {
  /** Extracted text content */
  str: string;
  /** Top-left X in logical page coordinates */
  x: number;
  /** Top-left Y in logical page coordinates */
  y: number;
  /** Bounding width in logical page coordinates */
  width: number;
  /** Bounding height in logical page coordinates */
  height: number;
  /** Logical font size in px */
  fontSize: number;
  /** Optional rotation in degrees (omitted when ~0) */
  angle?: number;
  /** True when PDF.js marked an end-of-line after this span */
  hasEOL?: boolean;
}

export interface PageBackgroundImage {
  src: string;
  name: string;
  sourceType: 'pdf' | 'image';
  pageNumber?: number;
  opacity: number;
  /** Preserved text spans for imported text-based PDFs (enables selection, copy & searchable PDF export) */
  textLayer?: PdfTextSpan[];
}

export interface CanvasPage {
  id: string;
  title: string;
  width: number;
  height: number;
  strokes: Stroke[];
  texts: CanvasTextItem[];
  images: CanvasImageItem[];
  occlusions: CanvasOcclusionItem[];
  paperConfig: PaperConfig;
  backgroundImage?: PageBackgroundImage | null;
}

export interface CanvasSnapshot {
  strokes: Stroke[];
  texts: CanvasTextItem[];
  images: CanvasImageItem[];
  occlusions?: CanvasOcclusionItem[];
}

export interface Folder {
  id: string;
  name: string;
  color: string;
  parentId: string | null;
  /** Optional explicit sibling display order (set via drag & drop) */
  sortOrder?: number;
  createdAt: number;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  folderId: string | null;
  /** Optional explicit sibling display order within its folder (set via drag & drop) */
  sortOrder?: number;
  attachments: NoteImageAttachment[];
  pages: CanvasPage[];
  activePageId: string;
  /** Optional standalone flashcards belonging to this note */
  flashcards?: ManualFlashcard[];
  /** Optional per-note overrides for local settings (undefined keys inherit from global AppSettings) */
  settings?: Partial<NoteLocalSettings>;
  createdAt: number;
  updatedAt: number;
}

export const FOLDER_COLORS = [
  '#4f46e5', // Indigo
  '#2563eb', // Blue
  '#059669', // Emerald
  '#d97706', // Amber
  '#dc2626', // Red
  '#9333ea', // Purple
  '#0891b2', // Cyan
  '#64748b', // Slate
] as const;

export interface HistoryState {
  past: CanvasSnapshot[];
  future: CanvasSnapshot[];
}

export interface PageSizePreset {
  id: string;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
}

export const MIN_PAGE_DIMENSION = 320;
export const MAX_PAGE_WIDTH = 3200;
export const MAX_PAGE_HEIGHT = 6000;

export const DEFAULT_CANVAS_WIDTH = 794;
export const DEFAULT_CANVAS_HEIGHT = 1123;

export const PAGE_SIZE_PRESETS: PageSizePreset[] = [
  { id: 'a4-p', label: 'A4 Hochformat', shortLabel: 'A4 Hoch', width: 794, height: 1123 },
  { id: 'a4-l', label: 'A4 Querformat', shortLabel: 'A4 Quer', width: 1123, height: 794 },
  { id: 'a5-p', label: 'A5 Notizheft', shortLabel: 'A5', width: 559, height: 794 },
  { id: 'square', label: 'Quadrat', shortLabel: 'Quadrat', width: 1000, height: 1000 },
  { id: 'slide-16-9', label: '16:9 Whiteboard', shortLabel: '16:9', width: 1280, height: 720 },
  { id: 'wide', label: 'Breitbild / Timeline', shortLabel: 'Breit', width: 1600, height: 760 },
  { id: 'long', label: 'Langes Blatt', shortLabel: 'Lang', width: 900, height: 1650 },
  { id: 'card', label: 'Karte / Mobil', shortLabel: 'Karte', width: 460, height: 780 },
];

export const DEFAULT_PAPER_CONFIG: PaperConfig = {
  pattern: 'grid',
  backgroundColor: '#fcf9f2',
  lineColor: 'auto',
  spacing: 34,
  lineOpacity: 0.24,
  showMargin: false,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  canvasMode: 'pages',
  stabilization: 'light',
  pressureSensitivity: true,
  drawAndHoldShapes: true,
  stylusOnly: false,
  oneFingerScroll: true,
  palmSensitivity: 'normal',
  pinchZoomEnabled: true,
  scrollMomentum: true,
  showSheetHeaders: true,
  editorFontSize: 15,
  editorFontFamily: 'sans',
  editorSpellCheck: true,
  autoEnableStylusOnly: true,
  defaultViewMode: 'canvas',
  defaultPagePresetId: 'a4-p',
  defaultPaperConfig: { ...DEFAULT_PAPER_CONFIG },
  pngExportScale: 2,
  autosaveDelayMs: 450,
};

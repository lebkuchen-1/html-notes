import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_CANVAS_HEIGHT,
  DEFAULT_CANVAS_WIDTH,
  DEFAULT_PAPER_CONFIG,
  FOLDER_COLORS,
  MAX_PAGE_HEIGHT,
  MAX_PAGE_WIDTH,
  MIN_PAGE_DIMENSION,
  OCCLUSION_COLORS,
  PAGE_SIZE_PRESETS,
  type AppSettings,
  type CanvasFontFamily,
  type CanvasImageItem,
  type CanvasOcclusionItem,
  type CanvasPage,
  type CanvasTextItem,
  type EditorFontFamily,
  type FlashcardProgress,
  type Folder,
  type ManualFlashcard,
  type Note,
  type NoteImageAttachment,
  type NoteLocalSettings,
  type PageBackgroundImage,
  type PalmSensitivity,
  type PaperConfig,
  type PaperPattern,
  type PdfTextSpan,
  type StabilizationLevel,
  type Stroke,
  type ThemeMode,
  type ViewMode,
} from '../types';
import {
  compactIndexedDbWorkspace,
  isIndexedDbAvailable,
  loadWorkspaceFromIndexedDb,
  replaceFoldersInIndexedDb,
  saveFullWorkspaceToIndexedDb,
  syncNotesDeltaToIndexedDb,
} from './db';
import { estimateStrokeBinaryBytes, optimizeStroke } from './strokeCodec';

export type StorageBackend = 'indexeddb' | 'localstorage';

const STORAGE_KEYS = {
  NOTES: 'solid-notes:v1:notes',
  FOLDERS: 'solid-notes:v1:folders',
  THEME: 'solid-notes:v1:theme',
  VIEW_MODE: 'solid-notes:v1:viewMode',
  ACTIVE_ID: 'solid-notes:v1:activeId',
  OPEN_TABS: 'solid-notes:v1:openTabs',
  SCREEN: 'solid-notes:v1:screen',
  SETTINGS: 'solid-notes:v1:settings',
  COLLAPSED_FOLDERS: 'solid-notes:v1:collapsedFolders',
  FAVORITES_COLLAPSED: 'solid-notes:v1:favoritesCollapsed',
  CANVAS_DEFAULT_MIGRATED: 'solid-notes:v2:canvasDefaultMigrated',
} as const;

function migrateCanvasDefaultIfNeeded(): void {
  try {
    if (localStorage.getItem(STORAGE_KEYS.CANVAS_DEFAULT_MIGRATED)) return;

    const rawSettings = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings);
      if (parsed && typeof parsed === 'object' && parsed.defaultViewMode === 'split') {
        parsed.defaultViewMode = 'canvas';
        localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(parsed));
      }
    }

    const savedViewMode = localStorage.getItem(STORAGE_KEYS.VIEW_MODE);
    if (savedViewMode === 'split') {
      localStorage.setItem(STORAGE_KEYS.VIEW_MODE, 'canvas');
    }

    localStorage.setItem(STORAGE_KEYS.CANVAS_DEFAULT_MIGRATED, '1');
  } catch {
    // ignore
  }
}

export interface PaperPreset {
  id: string;
  label: string;
  config: Partial<PaperConfig>;
  previewBg: string;
  previewLine: string;
}

export const PAPER_PRESETS: PaperPreset[] = [
  {
    id: 'cream',
    label: 'Warmes Papier',
    previewBg: '#fcf9f2',
    previewLine: '#b4a58c',
    config: {
      backgroundColor: '#fcf9f2',
      lineColor: '#9c8c74',
      lineOpacity: 0.24,
    },
  },
  {
    id: 'white',
    label: 'Reinweiß',
    previewBg: '#ffffff',
    previewLine: '#94a3b8',
    config: {
      backgroundColor: '#ffffff',
      lineColor: '#64748b',
      lineOpacity: 0.2,
    },
  },
  {
    id: 'legal',
    label: 'Notizblock Gelb',
    previewBg: '#fef9db',
    previewLine: '#60a5fa',
    config: {
      backgroundColor: '#fef9db',
      lineColor: '#3b82f6',
      lineOpacity: 0.28,
      pattern: 'lined',
      showMargin: true,
    },
  },
  {
    id: 'sky',
    label: 'Himmelblau',
    previewBg: '#f0f7ff',
    previewLine: '#60a5fa',
    config: {
      backgroundColor: '#f0f7ff',
      lineColor: '#3b82f6',
      lineOpacity: 0.22,
    },
  },
  {
    id: 'mint',
    label: 'Salbei',
    previewBg: '#f1f9f4',
    previewLine: '#34d399',
    config: {
      backgroundColor: '#f1f9f4',
      lineColor: '#059669',
      lineOpacity: 0.22,
    },
  },
  {
    id: 'lavender',
    label: 'Lavendel',
    previewBg: '#f6f3ff',
    previewLine: '#8b5cf6',
    config: {
      backgroundColor: '#f6f3ff',
      lineColor: '#7c3aed',
      lineOpacity: 0.2,
    },
  },
  {
    id: 'blueprint',
    label: 'Blaupause',
    previewBg: '#163a6b',
    previewLine: '#93c5fd',
    config: {
      backgroundColor: '#163a6b',
      lineColor: '#93c5fd',
      lineOpacity: 0.26,
      pattern: 'grid',
      showMargin: false,
    },
  },
  {
    id: 'chalkboard',
    label: 'Tafelgrün',
    previewBg: '#1c3329',
    previewLine: '#cbd5e1',
    config: {
      backgroundColor: '#1c3329',
      lineColor: '#e2e8f0',
      lineOpacity: 0.18,
    },
  },
  {
    id: 'slate',
    label: 'Nachtschiefer',
    previewBg: '#181c26',
    previewLine: '#94a3b8',
    config: {
      backgroundColor: '#181c26',
      lineColor: '#94a3b8',
      lineOpacity: 0.22,
    },
  },
];

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function clampPageWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_CANVAS_WIDTH;
  return Math.max(MIN_PAGE_DIMENSION, Math.min(MAX_PAGE_WIDTH, Math.round(width)));
}

export function clampPageHeight(height: number): number {
  if (!Number.isFinite(height)) return DEFAULT_CANVAS_HEIGHT;
  return Math.max(MIN_PAGE_DIMENSION, Math.min(MAX_PAGE_HEIGHT, Math.round(height)));
}

export function createCanvasPage(options?: {
  title?: string;
  width?: number;
  height?: number;
  paperConfig?: Partial<PaperConfig>;
}): CanvasPage {
  return {
    id: generateId(),
    title: options?.title ?? 'Seite 1',
    width: clampPageWidth(options?.width ?? DEFAULT_CANVAS_WIDTH),
    height: clampPageHeight(options?.height ?? DEFAULT_CANVAS_HEIGHT),
    strokes: [],
    texts: [],
    images: [],
    occlusions: [],
    paperConfig: {
      ...DEFAULT_PAPER_CONFIG,
      ...(options?.paperConfig ?? {}),
    },
  };
}

function createSamplePage1(): CanvasPage {
  const wavePoints = [];
  for (let i = 0; i <= 36; i++) {
    const t = i / 36;
    const x = 86 + t * 620;
    const y = 410 + Math.sin(t * Math.PI * 4) * 22;
    const pressure = 0.35 + Math.sin(t * Math.PI) * 0.55;
    wavePoints.push({ x, y, pressure });
  }

  return {
    id: generateId(),
    title: 'A4 Skizze',
    width: 794,
    height: 1123,
    paperConfig: {
      ...DEFAULT_PAPER_CONFIG,
      pattern: 'grid',
      backgroundColor: '#fcf9f2',
      lineColor: '#9c8c74',
      spacing: 34,
      lineOpacity: 0.24,
      showMargin: false,
    },
    strokes: [
      {
        id: 'sample-hl-1',
        tool: 'highlighter',
        color: '#fde047',
        width: 28,
        opacity: 0.42,
        points: [
          { x: 84, y: 110, pressure: 0.5 },
          { x: 470, y: 110, pressure: 0.5 },
        ],
      },
      {
        id: 'sample-rect-1',
        tool: 'rect',
        color: '#4f46e5',
        width: 3.2,
        opacity: 1,
        points: [
          { x: 84, y: 185, pressure: 0.5 },
          { x: 304, y: 295, pressure: 0.5 },
        ],
      },
      {
        id: 'sample-arrow-1',
        tool: 'arrow',
        color: 'auto',
        width: 3,
        opacity: 1,
        points: [
          { x: 326, y: 240, pressure: 0.5 },
          { x: 468, y: 240, pressure: 0.5 },
        ],
      },
      {
        id: 'sample-ellipse-1',
        tool: 'ellipse',
        color: '#059669',
        width: 3.2,
        opacity: 1,
        points: [
          { x: 488, y: 180, pressure: 0.5 },
          { x: 710, y: 300, pressure: 0.5 },
        ],
      },
      {
        id: 'sample-wave-1',
        tool: 'pen',
        color: '#ea580c',
        width: 4.4,
        opacity: 1,
        points: wavePoints,
      },
    ],
    texts: [
      {
        id: 'sample-text-1',
        x: 88,
        y: 94,
        text: 'Skizzen & Text direkt auf dem Canvas',
        color: 'auto',
        fontSize: 24,
        fontFamily: 'sans',
        bold: true,
      },
      {
        id: 'sample-text-2',
        x: 124,
        y: 226,
        text: 'Texteingabe',
        color: '#4f46e5',
        fontSize: 22,
        fontFamily: 'sans',
        bold: true,
      },
      {
        id: 'sample-text-3',
        x: 534,
        y: 226,
        text: 'Stift & Form',
        color: '#059669',
        fontSize: 22,
        fontFamily: 'sans',
        bold: true,
      },
      {
        id: 'sample-text-4',
        x: 88,
        y: 478,
        text: 'Diese Seite hat A4-Hochformat (794 × 1123 px).\nÖffne oben „Seiten“ für die Seitenübersicht mit Seite 2 (16:9 Whiteboard)!',
        color: 'auto',
        fontSize: 18,
        fontFamily: 'sans',
        bold: false,
      },
    ],
    images: [],
    occlusions: [],
  };
}

function createSamplePage2(): CanvasPage {
  return {
    id: generateId(),
    title: '16:9 Whiteboard',
    width: 1280,
    height: 720,
    paperConfig: {
      pattern: 'grid',
      backgroundColor: '#f0f7ff',
      lineColor: '#3b82f6',
      spacing: 36,
      lineOpacity: 0.2,
      showMargin: false,
    },
    strokes: [
      {
        id: 'sample-p2-r1',
        tool: 'rect',
        color: '#2563eb',
        width: 3,
        opacity: 1,
        points: [
          { x: 110, y: 240, pressure: 0.5 },
          { x: 370, y: 420, pressure: 0.5 },
        ],
      },
      {
        id: 'sample-p2-a1',
        tool: 'arrow',
        color: 'auto',
        width: 3,
        opacity: 1,
        points: [
          { x: 390, y: 330, pressure: 0.5 },
          { x: 490, y: 330, pressure: 0.5 },
        ],
      },
      {
        id: 'sample-p2-r2',
        tool: 'rect',
        color: '#4f46e5',
        width: 3,
        opacity: 1,
        points: [
          { x: 510, y: 240, pressure: 0.5 },
          { x: 770, y: 420, pressure: 0.5 },
        ],
      },
      {
        id: 'sample-p2-a2',
        tool: 'arrow',
        color: 'auto',
        width: 3,
        opacity: 1,
        points: [
          { x: 790, y: 330, pressure: 0.5 },
          { x: 890, y: 330, pressure: 0.5 },
        ],
      },
      {
        id: 'sample-p2-r3',
        tool: 'rect',
        color: '#059669',
        width: 3,
        opacity: 1,
        points: [
          { x: 910, y: 240, pressure: 0.5 },
          { x: 1170, y: 420, pressure: 0.5 },
        ],
      },
    ],
    texts: [
      {
        id: 'sample-p2-t0',
        x: 110,
        y: 110,
        text: 'Seite 2: Individuelles Querformat (1280 × 720 px)',
        color: 'auto',
        fontSize: 30,
        fontFamily: 'sans',
        bold: true,
      },
      {
        id: 'sample-p2-t1',
        x: 185,
        y: 315,
        text: '1. Idee',
        color: '#2563eb',
        fontSize: 26,
        fontFamily: 'sans',
        bold: true,
      },
      {
        id: 'sample-p2-t2',
        x: 565,
        y: 315,
        text: '2. Entwurf',
        color: '#4f46e5',
        fontSize: 26,
        fontFamily: 'sans',
        bold: true,
      },
      {
        id: 'sample-p2-t3',
        x: 975,
        y: 315,
        text: '3. Fertig',
        color: '#059669',
        fontSize: 26,
        fontFamily: 'sans',
        bold: true,
      },
    ],
    images: [],
    occlusions: [],
  };
}

function normalizePaperConfig(rawPage: Record<string, unknown> | undefined): PaperConfig {
  const validPatterns: PaperPattern[] = ['blank', 'lined', 'grid', 'dots'];
  const rawCfg = (rawPage?.paperConfig ?? {}) as Partial<PaperConfig>;
  const legacyPaper = rawPage?.paper as PaperPattern | undefined;

  const pattern: PaperPattern =
    rawCfg.pattern && validPatterns.includes(rawCfg.pattern)
      ? rawCfg.pattern
      : legacyPaper && validPatterns.includes(legacyPaper)
        ? legacyPaper
        : DEFAULT_PAPER_CONFIG.pattern;

  return {
    pattern,
    backgroundColor:
      typeof rawCfg.backgroundColor === 'string' && rawCfg.backgroundColor.length > 0
        ? rawCfg.backgroundColor
        : DEFAULT_PAPER_CONFIG.backgroundColor,
    lineColor:
      typeof rawCfg.lineColor === 'string' && rawCfg.lineColor.length > 0
        ? rawCfg.lineColor
        : DEFAULT_PAPER_CONFIG.lineColor,
    spacing:
      typeof rawCfg.spacing === 'number' && rawCfg.spacing >= 16 && rawCfg.spacing <= 96
        ? rawCfg.spacing
        : DEFAULT_PAPER_CONFIG.spacing,
    lineOpacity:
      typeof rawCfg.lineOpacity === 'number' &&
      rawCfg.lineOpacity >= 0.05 &&
      rawCfg.lineOpacity <= 0.9
        ? rawCfg.lineOpacity
        : DEFAULT_PAPER_CONFIG.lineOpacity,
    showMargin:
      typeof rawCfg.showMargin === 'boolean'
        ? rawCfg.showMargin
        : pattern === 'lined',
  };
}

function normalizeTexts(rawPage: Record<string, unknown> | undefined): CanvasTextItem[] {
  const rawTexts = rawPage?.texts;
  if (!Array.isArray(rawTexts)) return [];
  return rawTexts
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t) => ({
      id: typeof t.id === 'string' ? t.id : generateId(),
      x: typeof t.x === 'number' ? t.x : 80,
      y: typeof t.y === 'number' ? t.y : 80,
      text: typeof t.text === 'string' ? t.text : '',
      color: typeof t.color === 'string' ? t.color : 'auto',
      fontSize: typeof t.fontSize === 'number' ? t.fontSize : 24,
      fontFamily: (t.fontFamily === 'serif' ||
      t.fontFamily === 'mono' ||
      t.fontFamily === 'hand' ||
      t.fontFamily === 'sans'
        ? t.fontFamily
        : 'sans') as CanvasFontFamily,
      bold: Boolean(t.bold),
      ...(typeof t.maxWidth === 'number' && t.maxWidth >= 80
        ? { maxWidth: Math.round(t.maxWidth) }
        : {}),
    }))
    .filter((t) => t.text.trim().length > 0);
}

function normalizeImages(rawPage: Record<string, unknown> | undefined): CanvasImageItem[] {
  const rawImages = rawPage?.images;
  if (!Array.isArray(rawImages)) return [];
  return rawImages
    .filter((img): img is Record<string, unknown> => Boolean(img && typeof img === 'object'))
    .map((img) => ({
      id: typeof img.id === 'string' ? img.id : generateId(),
      src: typeof img.src === 'string' ? img.src : '',
      name: typeof img.name === 'string' ? img.name : 'Bild',
      x: typeof img.x === 'number' ? img.x : 80,
      y: typeof img.y === 'number' ? img.y : 80,
      width: typeof img.width === 'number' && img.width > 10 ? img.width : 320,
      height: typeof img.height === 'number' && img.height > 10 ? img.height : 240,
      naturalWidth: typeof img.naturalWidth === 'number' ? img.naturalWidth : 320,
      naturalHeight: typeof img.naturalHeight === 'number' ? img.naturalHeight : 240,
      opacity:
        typeof img.opacity === 'number' && img.opacity >= 0.05 && img.opacity <= 1
          ? img.opacity
          : 1,
    }))
    .filter((img) => img.src.length > 0);
}

function normalizeOcclusions(
  rawPage: Record<string, unknown> | undefined
): CanvasOcclusionItem[] {
  const rawList = rawPage?.occlusions;
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
    .map((o) => ({
      id: typeof o.id === 'string' ? o.id : generateId(),
      x: typeof o.x === 'number' && Number.isFinite(o.x) ? o.x : 80,
      y: typeof o.y === 'number' && Number.isFinite(o.y) ? o.y : 80,
      width: typeof o.width === 'number' && o.width >= 16 ? o.width : 120,
      height: typeof o.height === 'number' && o.height >= 16 ? o.height : 48,
      color:
        typeof o.color === 'string' && o.color.length > 0
          ? o.color
          : OCCLUSION_COLORS[0],
      ...(typeof o.label === 'string' && o.label.trim().length > 0
        ? { label: o.label }
        : {}),
      ...(typeof o.groupId === 'string' && o.groupId.trim().length > 0
        ? { groupId: o.groupId.trim() }
        : {}),
      ...(typeof o.pairId === 'string' && o.pairId.trim().length > 0
        ? { pairId: o.pairId.trim() }
        : {}),
      ...(o.pairRole === 'a' || o.pairRole === 'b' ? { pairRole: o.pairRole } : {}),
      ...(typeof o.bidirectional === 'boolean'
        ? { bidirectional: o.bidirectional }
        : {}),
    }));
}

function normalizeManualFlashcards(
  rawNote: Record<string, unknown>
): ManualFlashcard[] {
  const rawList = rawNote.flashcards;
  if (!Array.isArray(rawList)) return [];
  const now = Date.now();
  return rawList
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => ({
      id: typeof c.id === 'string' ? c.id : generateId(),
      kind: (c.kind === 'cloze' ? 'cloze' : 'basic') as 'basic' | 'cloze',
      front: typeof c.front === 'string' ? c.front : '',
      back: typeof c.back === 'string' ? c.back : '',
      bidirectional: Boolean(c.bidirectional),
      ...(typeof c.hint === 'string' && c.hint.trim().length > 0
        ? { hint: c.hint.trim() }
        : {}),
      createdAt: typeof c.createdAt === 'number' ? c.createdAt : now,
      updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : now,
    }))
    .filter((c) => c.front.trim().length > 0);
}

function normalizePdfTextLayer(raw: unknown): PdfTextSpan[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: PdfTextSpan[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.str !== 'string' || rec.str.length === 0) continue;
    const x = typeof rec.x === 'number' && Number.isFinite(rec.x) ? rec.x : 0;
    const y = typeof rec.y === 'number' && Number.isFinite(rec.y) ? rec.y : 0;
    const width =
      typeof rec.width === 'number' && Number.isFinite(rec.width) && rec.width > 0
        ? rec.width
        : 4;
    const height =
      typeof rec.height === 'number' && Number.isFinite(rec.height) && rec.height > 0
        ? rec.height
        : 12;
    const fontSize =
      typeof rec.fontSize === 'number' && Number.isFinite(rec.fontSize) && rec.fontSize > 0
        ? rec.fontSize
        : height;
    const span: PdfTextSpan = { str: rec.str, x, y, width, height, fontSize };
    if (typeof rec.angle === 'number' && Number.isFinite(rec.angle) && Math.abs(rec.angle) > 0.2) {
      span.angle = rec.angle;
    }
    if (rec.hasEOL === true) {
      span.hasEOL = true;
    }
    out.push(span);
  }
  return out.length > 0 ? out : undefined;
}

function normalizePage(rawPage: Record<string, unknown>, index: number): CanvasPage {
  const rawWidth =
    typeof rawPage.width === 'number'
      ? rawPage.width
      : typeof rawPage.logicalWidth === 'number'
        ? rawPage.logicalWidth
        : DEFAULT_CANVAS_WIDTH;
  const rawHeight =
    typeof rawPage.height === 'number'
      ? rawPage.height
      : typeof rawPage.logicalHeight === 'number'
        ? rawPage.logicalHeight
        : DEFAULT_CANVAS_HEIGHT;

  const rawBg = rawPage.backgroundImage as Record<string, unknown> | null | undefined;
  const parsedTextLayer = rawBg ? normalizePdfTextLayer(rawBg.textLayer) : undefined;
  const backgroundImage: PageBackgroundImage | null =
    rawBg && typeof rawBg === 'object' && typeof rawBg.src === 'string' && rawBg.src.length > 0
      ? {
          src: rawBg.src,
          name: typeof rawBg.name === 'string' ? rawBg.name : 'Hintergrund',
          sourceType: rawBg.sourceType === 'pdf' ? 'pdf' : 'image',
          pageNumber: typeof rawBg.pageNumber === 'number' ? rawBg.pageNumber : undefined,
          opacity:
            typeof rawBg.opacity === 'number' && rawBg.opacity >= 0.05 && rawBg.opacity <= 1
              ? rawBg.opacity
              : 1,
          ...(parsedTextLayer ? { textLayer: parsedTextLayer } : {}),
        }
      : null;

  return {
    id: typeof rawPage.id === 'string' ? rawPage.id : generateId(),
    title:
      typeof rawPage.title === 'string' && rawPage.title.trim().length > 0
        ? rawPage.title
        : `Seite ${index + 1}`,
    width: clampPageWidth(rawWidth),
    height: clampPageHeight(rawHeight),
    strokes: Array.isArray(rawPage.strokes) ? (rawPage.strokes as Stroke[]) : [],
    texts: normalizeTexts(rawPage),
    images: normalizeImages(rawPage),
    occlusions: normalizeOcclusions(rawPage),
    paperConfig: normalizePaperConfig(rawPage),
    backgroundImage,
  };
}

function normalizeAttachments(raw: Record<string, unknown>): NoteImageAttachment[] {
  const rawAtt = raw.attachments;
  if (!Array.isArray(rawAtt)) return [];
  return rawAtt
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
    .map((a) => ({
      id: typeof a.id === 'string' ? a.id : generateId(),
      name: typeof a.name === 'string' ? a.name : 'Bild',
      src: typeof a.src === 'string' ? a.src : '',
    }))
    .filter((a) => a.src.length > 0);
}

export function createWelcomeNote(folderId: string | null = null): Note {
  const now = Date.now();
  const page1 = createSamplePage1();
  const page2 = createSamplePage2();

  return {
    id: generateId(),
    title: 'Willkommen bei Notizblock',
    content: `# Text, Stift & Individuelle Seiten

Schreibe strukturierte **Markdown-Notizen** auf der linken Seite und arbeite rechts auf beliebig vielen **individuellen Canvas-Seiten**.

## Funktionen im Überblick

- [x] **Individuelle Seitengrößen**: Jede Seite hat ihre eigene Breite & Höhe (z. B. A4 Hochformat + 16:9 Whiteboard in derselben Notiz)
- [x] **Seitenübersicht & Kontinuierliche Sicht**: Alle Seiten untereinander scrollen oder in der Übersicht verwalten
- [x] **Notiz-Tabs & Ordner**: Mehrere Notizen in Tabs öffnen und in Ordnern (auch verschachtelt) organisieren
- [x] **Stifteingabe, Text & Bilder** direkt auf dem Canvas (inkl. Drag & Drop und \`Strg+V\`)
- [x] **Konfigurierbarer Hintergrund** pro Seite (Farbe, Zeilen, Kästchen, Punkte, Randlinie)
- [ ] Eigene Seite als **PNG** exportieren

> Tipp: Ziehe eine Notiz in der Seitenleiste einfach auf einen **Ordner**, um sie einzusortieren.`,
    tags: ['Start', 'Anleitung'],
    pinned: true,
    folderId,
    attachments: [],
    pages: [page1, page2],
    activePageId: page1.id,
    createdAt: now,
    updatedAt: now,
  };
}

export function createEmptyNote(title = '', folderId: string | null = null): Note {
  const now = Date.now();
  const firstPage = createCanvasPage({ title: 'Seite 1' });
  return {
    id: generateId(),
    title,
    content: '',
    tags: [],
    pinned: false,
    folderId,
    attachments: [],
    pages: [firstPage],
    activePageId: firstPage.id,
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeFolder(raw: Record<string, unknown>): Folder {
  const sortOrder =
    typeof raw.sortOrder === 'number' && Number.isFinite(raw.sortOrder)
      ? raw.sortOrder
      : undefined;
  return {
    id: typeof raw.id === 'string' ? raw.id : generateId(),
    name:
      typeof raw.name === 'string' && raw.name.trim().length > 0
        ? raw.name.trim()
        : 'Ordner',
    color:
      typeof raw.color === 'string' && raw.color.length > 0
        ? raw.color
        : FOLDER_COLORS[0],
    parentId: typeof raw.parentId === 'string' ? raw.parentId : null,
    ...(sortOrder !== undefined ? { sortOrder } : {}),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
  };
}

export function normalizeNote(raw: Record<string, unknown>): Note {
  let pages: CanvasPage[] = [];

  if (Array.isArray(raw.pages) && raw.pages.length > 0) {
    pages = raw.pages
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
      .map((p, idx) => normalizePage(p, idx));
  } else if (raw.canvas && typeof raw.canvas === 'object') {
    // Seamless migration from legacy single-canvas note format
    pages = [normalizePage(raw.canvas as Record<string, unknown>, 0)];
  }

  if (pages.length === 0) {
    pages = [createCanvasPage({ title: 'Seite 1' })];
  }

  const rawActivePageId = typeof raw.activePageId === 'string' ? raw.activePageId : '';
  const activePageId = pages.some((p) => p.id === rawActivePageId)
    ? rawActivePageId
    : pages[0].id;

  const normalizedSettings = normalizeNoteSettings(raw.settings);
  const normalizedFlashcards = normalizeManualFlashcards(raw);
  const sortOrder =
    typeof raw.sortOrder === 'number' && Number.isFinite(raw.sortOrder)
      ? raw.sortOrder
      : undefined;

  return {
    id: typeof raw.id === 'string' ? raw.id : generateId(),
    title: typeof raw.title === 'string' ? raw.title : '',
    content: typeof raw.content === 'string' ? raw.content : '',
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((t): t is string => typeof t === 'string')
      : [],
    pinned: Boolean(raw.pinned),
    folderId: typeof raw.folderId === 'string' ? raw.folderId : null,
    ...(sortOrder !== undefined ? { sortOrder } : {}),
    attachments: normalizeAttachments(raw),
    pages,
    activePageId,
    ...(normalizedFlashcards.length > 0 ? { flashcards: normalizedFlashcards } : {}),
    ...(normalizedSettings && Object.keys(normalizedSettings).length > 0
      ? { settings: normalizedSettings }
      : {}),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

export function normalizeNoteSettings(raw: unknown): Partial<NoteLocalSettings> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const out: Partial<NoteLocalSettings> = {};

  if (obj.canvasMode === 'pages' || obj.canvasMode === 'infinite') {
    out.canvasMode = obj.canvasMode;
  }
  if (obj.stabilization === 'off' || obj.stabilization === 'light' || obj.stabilization === 'medium') {
    out.stabilization = obj.stabilization as StabilizationLevel;
  }
  if (typeof obj.pressureSensitivity === 'boolean') {
    out.pressureSensitivity = obj.pressureSensitivity;
  }
  if (typeof obj.drawAndHoldShapes === 'boolean') {
    out.drawAndHoldShapes = obj.drawAndHoldShapes;
  }
  if (typeof obj.stylusOnly === 'boolean') {
    out.stylusOnly = obj.stylusOnly;
  }
  if (typeof obj.oneFingerScroll === 'boolean') {
    out.oneFingerScroll = obj.oneFingerScroll;
  }
  if (obj.palmSensitivity === 'low' || obj.palmSensitivity === 'normal' || obj.palmSensitivity === 'high') {
    out.palmSensitivity = obj.palmSensitivity as PalmSensitivity;
  }
  if (typeof obj.pinchZoomEnabled === 'boolean') {
    out.pinchZoomEnabled = obj.pinchZoomEnabled;
  }
  if (typeof obj.scrollMomentum === 'boolean') {
    out.scrollMomentum = obj.scrollMomentum;
  }
  if (typeof obj.showSheetHeaders === 'boolean') {
    out.showSheetHeaders = obj.showSheetHeaders;
  }
  if (typeof obj.editorFontSize === 'number' && obj.editorFontSize >= 12 && obj.editorFontSize <= 24) {
    out.editorFontSize = Math.round(obj.editorFontSize);
  }
  if (obj.editorFontFamily === 'sans' || obj.editorFontFamily === 'serif' || obj.editorFontFamily === 'mono') {
    out.editorFontFamily = obj.editorFontFamily as EditorFontFamily;
  }
  if (typeof obj.editorSpellCheck === 'boolean') {
    out.editorSpellCheck = obj.editorSpellCheck;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeAppSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_APP_SETTINGS,
      defaultPaperConfig: { ...DEFAULT_APP_SETTINGS.defaultPaperConfig },
    };
  }
  const obj = raw as Record<string, unknown>;
  const localPart = normalizeNoteSettings(obj) ?? {};
  const validPreset =
    typeof obj.defaultPagePresetId === 'string' &&
    PAGE_SIZE_PRESETS.some((p) => p.id === obj.defaultPagePresetId)
      ? obj.defaultPagePresetId
      : DEFAULT_APP_SETTINGS.defaultPagePresetId;
  const pngScale: 1 | 2 | 3 =
    obj.pngExportScale === 1 || obj.pngExportScale === 2 || obj.pngExportScale === 3
      ? obj.pngExportScale
      : DEFAULT_APP_SETTINGS.pngExportScale;
  const autosave =
    typeof obj.autosaveDelayMs === 'number' &&
    obj.autosaveDelayMs >= 150 &&
    obj.autosaveDelayMs <= 3000
      ? Math.round(obj.autosaveDelayMs)
      : DEFAULT_APP_SETTINGS.autosaveDelayMs;

  return {
    ...DEFAULT_APP_SETTINGS,
    ...localPart,
    autoEnableStylusOnly:
      typeof obj.autoEnableStylusOnly === 'boolean'
        ? obj.autoEnableStylusOnly
        : DEFAULT_APP_SETTINGS.autoEnableStylusOnly,
    defaultViewMode:
      obj.defaultViewMode === 'split' ||
      obj.defaultViewMode === 'text' ||
      obj.defaultViewMode === 'canvas'
        ? obj.defaultViewMode
        : DEFAULT_APP_SETTINGS.defaultViewMode,
    defaultPagePresetId: validPreset,
    defaultPaperConfig: normalizePaperConfig({ paperConfig: obj.defaultPaperConfig }),
    pngExportScale: pngScale,
    autosaveDelayMs: autosave,
  };
}

export function loadAppSettings(): AppSettings {
  migrateCanvasDefaultIfNeeded();
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!raw) return normalizeAppSettings(null);
    return normalizeAppSettings(JSON.parse(raw));
  } catch {
    return normalizeAppSettings(null);
  }
}

export function saveAppSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function estimateStorageUsageBytes(): number {
  try {
    let total = 0;
    for (const key of Object.values(STORAGE_KEYS)) {
      const val = localStorage.getItem(key);
      if (val) total += (key.length + val.length) * 2;
    }
    return total;
  } catch {
    return 0;
  }
}

export interface WorkspaceStorageBreakdown {
  strokeBytes: number;
  mediaBytes: number;
  textAndMetaBytes: number;
  totalLogicalBytes: number;
  totalPages: number;
  totalStrokes: number;
  totalPoints: number;
  uniqueMediaCount: number;
}

function makeMediaDedupKey(src: string): string {
  const len = src.length;
  if (len <= 160) return src;
  return `${len}:${src.slice(0, 80)}:${src.slice(len - 80)}`;
}

function estimateRawMediaBytes(src: string): number {
  if (!src) return 0;
  if (src.startsWith('data:')) {
    const commaIdx = src.indexOf(',');
    if (commaIdx > 0 && src.slice(5, commaIdx).includes(';base64')) {
      const b64Len = src.length - commaIdx - 1;
      return Math.round(b64Len * 0.75);
    }
  }
  return src.length;
}

export function computeWorkspaceStorageBreakdown(
  notes: Note[],
  folders: Folder[]
): WorkspaceStorageBreakdown {
  let strokeBytes = 0;
  let mediaBytes = 0;
  let textAndMetaBytes = folders.length * 140;
  let totalPages = 0;
  let totalStrokes = 0;
  let totalPoints = 0;
  const seenMedia = new Set<string>();

  const countMedia = (src: string | undefined) => {
    if (!src) return;
    const key = makeMediaDedupKey(src);
    if (seenMedia.has(key)) return;
    seenMedia.add(key);
    mediaBytes += estimateRawMediaBytes(src);
  };

  for (const note of notes) {
    textAndMetaBytes += 220 + (note.title.length + note.content.length) * 2;
    for (const att of note.attachments) {
      textAndMetaBytes += 64;
      countMedia(att.src);
    }
    totalPages += note.pages.length;
    for (const page of note.pages) {
      textAndMetaBytes += 180 + page.title.length * 2;
      if (page.backgroundImage?.src) {
        textAndMetaBytes += 80;
        countMedia(page.backgroundImage.src);
      }
      for (const img of page.images) {
        textAndMetaBytes += 110;
        countMedia(img.src);
      }
      for (const text of page.texts) {
        textAndMetaBytes += 90 + text.text.length * 2;
      }
      totalStrokes += page.strokes.length;
      for (const stroke of page.strokes) {
        totalPoints += stroke.points.length;
        strokeBytes += estimateStrokeBinaryBytes(stroke);
      }
    }
  }

  return {
    strokeBytes,
    mediaBytes,
    textAndMetaBytes,
    totalLogicalBytes: strokeBytes + mediaBytes + textAndMetaBytes,
    totalPages,
    totalStrokes,
    totalPoints,
    uniqueMediaCount: seenMedia.size,
  };
}

export function estimateWorkspacePayloadBytes(
  notes: Note[],
  folders: Folder[]
): number {
  return computeWorkspaceStorageBreakdown(notes, folders).totalLogicalBytes;
}

export function optimizeWorkspaceStrokes(notes: Note[]): {
  notes: Note[];
  beforePoints: number;
  afterPoints: number;
  changed: boolean;
} {
  let beforePoints = 0;
  let afterPoints = 0;
  let changed = false;

  const nextNotes = notes.map((note) => {
    let noteChanged = false;
    const nextPages = note.pages.map((page) => {
      let pageChanged = false;
      const nextStrokes = page.strokes.map((stroke) => {
        beforePoints += stroke.points.length;
        const opt = optimizeStroke(stroke);
        afterPoints += opt.points.length;
        if (opt !== stroke && opt.points.length !== stroke.points.length) {
          pageChanged = true;
        }
        return opt;
      });
      if (pageChanged) {
        noteChanged = true;
      }
      return { ...page, strokes: nextStrokes };
    });
    if (noteChanged) {
      changed = true;
    }
    return { ...note, pages: nextPages };
  });

  return { notes: nextNotes, beforePoints, afterPoints, changed };
}

function createDefaultStarterWorkspace(): { notes: Note[]; folders: Folder[] } {
  const now = Date.now();
  const defaultFolders: Folder[] = [
    { id: generateId(), name: 'Allgemein', color: '#4f46e5', parentId: null, createdAt: now },
    { id: generateId(), name: 'Projekte', color: '#059669', parentId: null, createdAt: now + 1 },
  ];
  return {
    folders: defaultFolders,
    notes: [createWelcomeNote(defaultFolders[0].id)],
  };
}

function sanitizeNormalizedWorkspace(
  rawNotes: unknown[],
  rawFolders: unknown[]
): { notes: Note[]; folders: Folder[] } {
  const normalizedNotes: Note[] = rawNotes
    .filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === 'object')
    )
    .map(normalizeNote);

  let folders: Folder[] = rawFolders
    .filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === 'object')
    )
    .map(normalizeFolder);

  const folderIds = new Set(folders.map((f) => f.id));
  const folderParentMap = new Map<string, string | null>();
  for (const f of folders) {
    const validParent =
      f.parentId && folderIds.has(f.parentId) && f.parentId !== f.id ? f.parentId : null;
    folderParentMap.set(f.id, validParent);
  }
  // Break any accidental ancestor cycles defensively
  for (const f of folders) {
    const visited = new Set<string>([f.id]);
    let curr = folderParentMap.get(f.id) ?? null;
    while (curr) {
      if (visited.has(curr)) {
        folderParentMap.set(f.id, null);
        break;
      }
      visited.add(curr);
      curr = folderParentMap.get(curr) ?? null;
    }
  }
  folders = folders
    .map((f) => ({
      ...f,
      parentId: folderParentMap.get(f.id) ?? null,
    }))
    .sort((a, b) => {
      const ao = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
      const bo = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
      if (ao !== bo) return ao - bo;
      return a.createdAt - b.createdAt;
    });

  const notes = (normalizedNotes.length > 0 ? normalizedNotes : [createWelcomeNote()])
    .map((n) => ({
      ...n,
      folderId: n.folderId && folderIds.has(n.folderId) ? n.folderId : null,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);

  return { notes, folders };
}

export function loadInitialWorkspace(): { notes: Note[]; folders: Folder[] } {
  try {
    const rawNotes = localStorage.getItem(STORAGE_KEYS.NOTES);
    const rawFolders = localStorage.getItem(STORAGE_KEYS.FOLDERS);

    if (!rawNotes) {
      return createDefaultStarterWorkspace();
    }

    const parsedNotes = JSON.parse(rawNotes);
    const parsedFolders = rawFolders ? JSON.parse(rawFolders) : [];

    return sanitizeNormalizedWorkspace(
      Array.isArray(parsedNotes) ? parsedNotes : [],
      Array.isArray(parsedFolders) ? parsedFolders : []
    );
  } catch {
    return { notes: [createWelcomeNote()], folders: [] };
  }
}

export interface LoadedWorkspaceResult {
  notes: Note[];
  folders: Folder[];
  backend: StorageBackend;
}

/**
 * Loads the workspace from normalized IndexedDB v2 (binary packed stroke chunks + binary media blobs),
 * with a clean fallback to localStorage if IndexedDB is unavailable.
 */
export async function loadWorkspaceAsync(): Promise<LoadedWorkspaceResult> {
  if (isIndexedDbAvailable()) {
    try {
      const dbData = await loadWorkspaceFromIndexedDb();

      if (dbData.initialized) {
        const clean = sanitizeNormalizedWorkspace(dbData.notes, dbData.folders);
        return {
          ...clean,
          backend: 'indexeddb',
        };
      }

      // Brand-new workspace: seed starter notes/folders directly into IndexedDB v2
      const starter = createDefaultStarterWorkspace();
      const savedOk = await saveFullWorkspaceToIndexedDb(starter.notes, starter.folders);
      if (savedOk) {
        return {
          ...starter,
          backend: 'indexeddb',
        };
      }
    } catch {
      // Fall back cleanly to localStorage below
    }
  }

  const fallback = loadInitialWorkspace();
  return {
    ...fallback,
    backend: 'localstorage',
  };
}

export async function compactWorkspaceStorageAsync(
  notes: Note[],
  folders: Folder[],
  backend: StorageBackend
): Promise<boolean> {
  if (backend === 'indexeddb') {
    return compactIndexedDbWorkspace(notes, folders);
  }
  saveFolders(folders);
  return saveNotes(notes);
}

export async function saveNotesDeltaAsync(
  changedNotes: Note[],
  deletedIds: string[],
  allNotes: Note[],
  backend: StorageBackend
): Promise<boolean> {
  if (backend === 'indexeddb') {
    return syncNotesDeltaToIndexedDb(changedNotes, deletedIds);
  }
  return saveNotes(allNotes);
}

export async function saveFoldersAsync(
  folders: Folder[],
  backend: StorageBackend
): Promise<boolean> {
  if (backend === 'indexeddb') {
    return replaceFoldersInIndexedDb(folders);
  }
  saveFolders(folders);
  return true;
}

export function saveFolders(folders: Folder[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.FOLDERS, JSON.stringify(folders));
  } catch {
    // ignore
  }
}

export function saveNotes(notes: Note[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes));
    return true;
  } catch {
    return false;
  }
}

export function loadTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME);
    if (saved === 'light' || saved === 'dark') return saved;
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // ignore
  }
  return 'light';
}

export function saveTheme(theme: ThemeMode): void {
  try {
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
  } catch {
    // ignore
  }
}

export function loadViewMode(): ViewMode {
  migrateCanvasDefaultIfNeeded();
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.VIEW_MODE);
    if (saved === 'split' || saved === 'text' || saved === 'canvas') return saved;
  } catch {
    // ignore
  }
  return 'canvas';
}

export function saveViewMode(mode: ViewMode): void {
  try {
    localStorage.setItem(STORAGE_KEYS.VIEW_MODE, mode);
  } catch {
    // ignore
  }
}

export function loadActiveNoteId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_ID);
  } catch {
    return null;
  }
}

export function saveActiveNoteId(id: string | null): void {
  try {
    if (id) localStorage.setItem(STORAGE_KEYS.ACTIVE_ID, id);
    else localStorage.removeItem(STORAGE_KEYS.ACTIVE_ID);
  } catch {
    // ignore
  }
}

export function loadOpenTabIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.OPEN_TABS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    return [];
  }
}

export function saveOpenTabIds(ids: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.OPEN_TABS, JSON.stringify(ids));
  } catch {
    // ignore
  }
}

export function loadActiveScreen(): 'home' | 'note' {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.SCREEN);
    if (saved === 'home' || saved === 'note') return saved;
  } catch {
    // ignore
  }
  return 'home';
}

export function saveActiveScreen(screen: 'home' | 'note'): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SCREEN, screen);
  } catch {
    // ignore
  }
}

export function loadCollapsedFolderIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.COLLAPSED_FOLDERS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    return [];
  }
}

export function saveCollapsedFolderIds(ids: Iterable<string>): void {
  try {
    localStorage.setItem(STORAGE_KEYS.COLLAPSED_FOLDERS, JSON.stringify(Array.from(ids)));
  } catch {
    // ignore
  }
}

export function loadFavoritesCollapsed(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.FAVORITES_COLLAPSED);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // ignore
  }
  return true;
}

export function saveFavoritesCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEYS.FAVORITES_COLLAPSED, collapsed ? '1' : '0');
  } catch {
    // ignore
  }
}

export function exportNotesAsJson(
  notes: Note[],
  folders: Folder[] = [],
  settings?: AppSettings,
  flashcardProgress?: Record<string, FlashcardProgress>
) {
  const payload = {
    version: 2,
    folders,
    notes,
    ...(settings ? { settings } : {}),
    ...(flashcardProgress && Object.keys(flashcardProgress).length > 0
      ? { flashcardProgress }
      : {}),
  };
  const blob = new Blob([JSON.stringify(payload)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const dateStr = new Date().toISOString().slice(0, 10);
  a.download = `notizblock-backup-${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportNoteAsMarkdown(note: Note) {
  const titleLine = note.title.trim() ? `# ${note.title.trim()}\n\n` : '';
  const tagsLine =
    note.tags.length > 0 ? `Tags: ${note.tags.map((t) => `#${t}`).join(' ')}\n\n` : '';
  const body = `${titleLine}${tagsLine}${note.content}`;
  const blob = new Blob([body], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = (note.title.trim() || 'notiz')
    .toLowerCase()
    .replace(/[^a-z0-9äöüß_-]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  a.download = `${safeName || 'notiz'}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

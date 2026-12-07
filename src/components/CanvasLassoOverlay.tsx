import { createMemo, createSignal, For, Show } from 'solid-js';
import type { CanvasFontFamily, CanvasImageItem, CanvasTextItem } from '../types';
import type { LassoBounds, PdfLassoSelection } from '../utils/lasso';
import { ColorPickerPopover } from './ColorPickerPopover';
import {
  IconBringFront,
  IconCheck,
  IconCopy,
  IconImage,
  IconPalette,
  IconPlus,
  IconScissors,
  IconSendBack,
  IconText,
  IconTrash,
  IconX,
} from './Icons';

export type LassoResizeCorner = 'nw' | 'ne' | 'sw' | 'se' | 'w' | 'e';

const LASSO_RECOLOR_SWATCHES = [
  { value: 'auto', label: 'Tinte (Auto)' },
  { value: '#4f46e5', label: 'Indigo' },
  { value: '#2563eb', label: 'Blau' },
  { value: '#dc2626', label: 'Rot' },
  { value: '#059669', label: 'Smaragd' },
  { value: '#ea580c', label: 'Orange' },
  { value: '#9333ea', label: 'Violett' },
];

const LASSO_FONT_FAMILIES: { value: CanvasFontFamily; label: string }[] = [
  { value: 'sans', label: 'Sans' },
  { value: 'serif', label: 'Serif' },
  { value: 'hand', label: 'Hand' },
  { value: 'mono', label: 'Mono' },
];

interface CanvasLassoOverlayProps {
  leftPx: number;
  topPx: number;
  widthPx: number;
  heightPx: number;
  itemCount: number;
  strokeCount?: number;
  textCount?: number;
  imageCount?: number;
  hasBackgroundSnippet?: boolean;
  hasColorableItems: boolean;
  paperIsDark: boolean;
  isTransforming: boolean;
  singleSelectedImage?: CanvasImageItem | null;
  selectedTextSample?: CanvasTextItem | null;
  multiImagesOnPage?: boolean;
  onEditSingleText?: () => void;
  onStyleTexts?: (patch: {
    fontSizeDelta?: number;
    fontFamily?: CanvasFontFamily;
    bold?: boolean;
  }) => void;
  onImageOpacityStart?: () => void;
  onImageOpacityLive?: (opacity: number) => void;
  onImageOpacityCommit?: (opacity: number) => void;
  onImageBringFront?: () => void;
  onImageSendBack?: () => void;
  onStartMove: (e: PointerEvent) => void;
  onStartResize: (corner: LassoResizeCorner, e: PointerEvent) => void;
  onMoveTransform: (e: PointerEvent) => void;
  onEndTransform: (e: PointerEvent) => void;
  onRecolor: (color: string) => void;
  onCopy: () => void;
  onCut: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDismiss: () => void;
}

export function CanvasLassoOverlay(props: CanvasLassoOverlayProps) {
  const [colorPickerOpen, setColorPickerOpen] = createSignal(false);
  const [imageMenuOpen, setImageMenuOpen] = createSignal(false);
  const [textStyleOpen, setTextStyleOpen] = createSignal(false);

  const placeBarBelow = () => props.topPx < 54;

  const isSingleText = () =>
    (props.textCount ?? 0) === 1 &&
    (props.strokeCount ?? 0) === 0 &&
    (props.imageCount ?? 0) === 0 &&
    !props.hasBackgroundSnippet;

  const isSingleImage = () =>
    (props.imageCount ?? 0) === 1 &&
    (props.strokeCount ?? 0) === 0 &&
    (props.textCount ?? 0) === 0 &&
    !props.hasBackgroundSnippet &&
    Boolean(props.singleSelectedImage);

  const isPureBackgroundSnippet = () =>
    Boolean(props.hasBackgroundSnippet) &&
    (props.strokeCount ?? 0) === 0 &&
    (props.textCount ?? 0) === 0 &&
    (props.imageCount ?? 0) === 0;

  const hasDeletableItems = () =>
    (props.strokeCount ?? 0) > 0 ||
    (props.textCount ?? 0) > 0 ||
    (props.imageCount ?? 0) > 0;

  const showWidthHandles = () =>
    (props.textCount ?? 0) > 0 ||
    isSingleImage() ||
    Boolean(props.hasBackgroundSnippet);

  const countLabel = createMemo(() => {
    if (isPureBackgroundSnippet()) return 'Ausschnitt';
    if (isSingleText()) return '1 Text';
    if (isSingleImage()) return '1 Bild';
    return props.itemCount === 1 ? '1 Element' : `${props.itemCount} Elemente`;
  });

  const countTooltip = createMemo(() => {
    if (isPureBackgroundSnippet()) {
      return 'Hintergrund-Ausschnitt — Ziehen hebt eine bewegliche Kopie ab, Kopieren merkt den Ausschnitt für jede Seite';
    }
    const parts: string[] = [];
    const sc = props.strokeCount ?? 0;
    const tc = props.textCount ?? 0;
    const ic = props.imageCount ?? 0;
    if (sc > 0) parts.push(sc === 1 ? '1 Strich/Form' : `${sc} Striche/Formen`);
    if (tc > 0) parts.push(tc === 1 ? '1 Text' : `${tc} Texte`);
    if (ic > 0) parts.push(ic === 1 ? '1 Bild' : `${ic} Bilder`);
    if (props.hasBackgroundSnippet) parts.push('Hintergrund');
    const breakdown = parts.length > 0 ? `${parts.join(' · ')} — ` : '';
    return `${breakdown}Ziehen zum Verschieben · Ecken für Größe · Seiten für Breite`;
  });

  return (
    <div
      class="canvas-lasso-selection"
      classList={{
        'is-transforming': props.isTransforming,
        'is-bg-snippet': isPureBackgroundSnippet(),
      }}
      style={{
        left: `${props.leftPx}px`,
        top: `${props.topPx}px`,
        width: `${Math.max(24, props.widthPx)}px`,
        height: `${Math.max(24, props.heightPx)}px`,
      }}
      onPointerDown={props.onStartMove}
      onPointerMove={props.onMoveTransform}
      onPointerUp={props.onEndTransform}
      onPointerCancel={props.onEndTransform}
      onDblClick={(e) => {
        if (isSingleText() && props.onEditSingleText) {
          e.preventDefault();
          e.stopPropagation();
          props.onEditSingleText();
        }
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Floating Action Bar (hidden subtly while actively dragging/resizing) */}
      <Show when={!props.isTransforming}>
        <div
          class="canvas-text-bar canvas-lasso-bar"
          classList={{ 'is-below': placeBarBelow() }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span class="clb-count" title={countTooltip()}>
            {countLabel()}
          </span>

          <Show when={isSingleText() && props.onEditSingleText}>
            <button
              type="button"
              class="ctb-btn"
              onClick={() => props.onEditSingleText?.()}
              title="Text bearbeiten (oder Doppelklick)"
              aria-label="Text bearbeiten"
            >
              <IconText size={13} />
            </button>
          </Show>

          <Show when={(props.textCount ?? 0) > 0 && props.onStyleTexts && props.selectedTextSample}>
            <button
              type="button"
              class="ctb-btn ctb-style-trigger"
              classList={{ 'is-active': textStyleOpen() }}
              onClick={() => {
                setColorPickerOpen(false);
                setImageMenuOpen(false);
                setTextStyleOpen((v) => !v);
              }}
              title="Schriftart, Größe & Fett anpassen"
              aria-label="Text-Stil"
            >
              Aa
            </button>
          </Show>

          <Show when={isSingleImage()}>
            <button
              type="button"
              class="ctb-btn"
              classList={{ 'is-active': imageMenuOpen() }}
              onClick={() => {
                setColorPickerOpen(false);
                setTextStyleOpen(false);
                setImageMenuOpen((v) => !v);
              }}
              title="Bild-Optionen (Deckkraft & Reihenfolge)"
              aria-label="Bild-Optionen"
            >
              <IconImage size={13} />
            </button>
          </Show>

          <Show when={props.hasColorableItems}>
            <button
              type="button"
              class="ctb-btn"
              classList={{ 'is-active': colorPickerOpen() }}
              onClick={() => {
                setImageMenuOpen(false);
                setTextStyleOpen(false);
                setColorPickerOpen((v) => !v);
              }}
              title="Ausgewählte Striche & Texte umfärben"
              aria-label="Umfärben"
            >
              <IconPalette size={13} />
            </button>
          </Show>

          <button
            type="button"
            class="ctb-btn"
            onClick={() => props.onDuplicate()}
            title={
              isPureBackgroundSnippet()
                ? 'Ausschnitt als bewegliches Bild auf Seite duplizieren (Strg+D)'
                : 'Auswahl duplizieren (Strg+D)'
            }
            aria-label="Duplizieren"
          >
            <IconPlus size={13} />
          </button>

          <button
            type="button"
            class="ctb-btn"
            classList={{ 'ctb-text-btn': isPureBackgroundSnippet() }}
            onClick={() => props.onCopy()}
            title="Auswahl kopieren (Strg+C)"
            aria-label="Kopieren"
          >
            <IconCopy size={13} />
            <Show when={isPureBackgroundSnippet()}>
              <span>Kopieren</span>
            </Show>
          </button>

          <Show when={hasDeletableItems()}>
            <button
              type="button"
              class="ctb-btn"
              onClick={() => props.onCut()}
              title="Auswahl ausschneiden (Strg+X)"
              aria-label="Ausschneiden"
            >
              <IconScissors size={13} />
            </button>

            <button
              type="button"
              class="ctb-btn is-danger"
              onClick={() => props.onDelete()}
              title="Auswahl löschen (Entf)"
              aria-label="Löschen"
            >
              <IconTrash size={13} />
            </button>
          </Show>

          <button
            type="button"
            class="ctb-btn is-confirm"
            onClick={() => props.onDismiss()}
            title="Auswahl aufheben (Esc)"
            aria-label="Fertig"
          >
            <IconCheck size={13} />
          </button>

          {/* Compact inline text style popover (Bold, Font Family, Size) */}
          <Show
            when={
              (props.textCount ?? 0) > 0 &&
              textStyleOpen() &&
              Boolean(props.onStyleTexts) &&
              props.selectedTextSample
            }
          >
            {(sample) => (
              <div class="lasso-color-popover lasso-text-style-popover" role="group" aria-label="Text-Stil">
                <button
                  type="button"
                  class="ctb-btn ctb-bold"
                  classList={{ 'is-active': sample().bold }}
                  onClick={() => props.onStyleTexts?.({ bold: !sample().bold })}
                  title="Fett"
                >
                  B
                </button>
                <select
                  class="ctb-select"
                  value={sample().fontFamily}
                  onChange={(e) =>
                    props.onStyleTexts?.({
                      fontFamily: e.currentTarget.value as CanvasFontFamily,
                    })
                  }
                  title="Schriftart"
                >
                  <For each={LASSO_FONT_FAMILIES}>
                    {(f) => <option value={f.value}>{f.label}</option>}
                  </For>
                </select>
                <button
                  type="button"
                  class="ctb-btn"
                  onClick={() => props.onStyleTexts?.({ fontSizeDelta: -2 })}
                  title="Schrift kleiner"
                >
                  A-
                </button>
                <span class="lasso-font-size-val">{Math.round(sample().fontSize)}px</span>
                <button
                  type="button"
                  class="ctb-btn"
                  onClick={() => props.onStyleTexts?.({ fontSizeDelta: 2 })}
                  title="Schrift größer"
                >
                  A+
                </button>
              </div>
            )}
          </Show>

          {/* Compact inline image options popover (Deckkraft + Vordergrund/Hintergrund) */}
          <Show when={isSingleImage() && imageMenuOpen() && props.singleSelectedImage}>
            {(img) => (
              <div class="lasso-color-popover lasso-image-popover" role="group" aria-label="Bild-Optionen">
                <label class="cib-opacity" title="Deckkraft anpassen">
                  <span>{Math.round(img().opacity * 100)}%</span>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={img().opacity}
                    onPointerDown={() => props.onImageOpacityStart?.()}
                    onInput={(e) =>
                      props.onImageOpacityLive?.(Number(e.currentTarget.value))
                    }
                    onChange={(e) =>
                      props.onImageOpacityCommit?.(Number(e.currentTarget.value))
                    }
                  />
                </label>
                <Show when={props.multiImagesOnPage}>
                  <button
                    type="button"
                    class="ctb-btn"
                    onClick={() => props.onImageSendBack?.()}
                    title="In den Hintergrund"
                    aria-label="In den Hintergrund"
                  >
                    <IconSendBack size={13} />
                  </button>
                  <button
                    type="button"
                    class="ctb-btn"
                    onClick={() => props.onImageBringFront?.()}
                    title="In den Vordergrund"
                    aria-label="In den Vordergrund"
                  >
                    <IconBringFront size={13} />
                  </button>
                </Show>
              </div>
            )}
          </Show>

          {/* Compact inline recolor palette row */}
          <Show when={props.hasColorableItems && colorPickerOpen()}>
            <div class="lasso-color-popover" role="group" aria-label="Farbe ändern">
              <For each={LASSO_RECOLOR_SWATCHES}>
                {(sw) => {
                  const bg = () =>
                    sw.value === 'auto'
                      ? props.paperIsDark
                        ? '#f1f5f9'
                        : '#1e293b'
                      : sw.value;
                  return (
                    <button
                      type="button"
                      class="lasso-color-dot"
                      style={{ '--swatch-color': bg() }}
                      onClick={() => {
                        props.onRecolor(sw.value);
                        setColorPickerOpen(false);
                      }}
                      title={sw.label}
                      aria-label={`Umfärben: ${sw.label}`}
                    />
                  );
                }}
              </For>
              <ColorPickerPopover
                size="sm"
                palette="ink"
                title="Eigene Farbe wählen"
                value={props.paperIsDark ? '#f1f5f9' : '#4f46e5'}
                onCommit={(hex) => props.onRecolor(hex)}
              />
            </div>
          </Show>
        </div>
      </Show>

      {/* Proportional Corner Resize Handles (Größe) */}
      <button
        type="button"
        class="resize-handle is-nw"
        aria-label="Auswahl oben links skalieren"
        onPointerDown={(e) => props.onStartResize('nw', e)}
        onPointerMove={props.onMoveTransform}
        onPointerUp={props.onEndTransform}
        onPointerCancel={props.onEndTransform}
      />
      <button
        type="button"
        class="resize-handle is-ne"
        aria-label="Auswahl oben rechts skalieren"
        onPointerDown={(e) => props.onStartResize('ne', e)}
        onPointerMove={props.onMoveTransform}
        onPointerUp={props.onEndTransform}
        onPointerCancel={props.onEndTransform}
      />
      <button
        type="button"
        class="resize-handle is-sw"
        aria-label="Auswahl unten links skalieren"
        onPointerDown={(e) => props.onStartResize('sw', e)}
        onPointerMove={props.onMoveTransform}
        onPointerUp={props.onEndTransform}
        onPointerCancel={props.onEndTransform}
      />
      <button
        type="button"
        class="resize-handle is-se"
        aria-label="Auswahl unten rechts skalieren"
        onPointerDown={(e) => props.onStartResize('se', e)}
        onPointerMove={props.onMoveTransform}
        onPointerUp={props.onEndTransform}
        onPointerCancel={props.onEndTransform}
      />

      {/* Side Width Handles (Breite & Textumbruch-Form direkt anpassen) */}
      <Show when={showWidthHandles()}>
        <button
          type="button"
          class="resize-handle is-edge-w"
          title="Breite links anpassen"
          aria-label="Breite links anpassen"
          onPointerDown={(e) => props.onStartResize('w', e)}
          onPointerMove={props.onMoveTransform}
          onPointerUp={props.onEndTransform}
          onPointerCancel={props.onEndTransform}
        />
        <button
          type="button"
          class="resize-handle is-edge-e"
          title="Breite rechts anpassen"
          aria-label="Breite rechts anpassen"
          onPointerDown={(e) => props.onStartResize('e', e)}
          onPointerMove={props.onMoveTransform}
          onPointerUp={props.onEndTransform}
          onPointerCancel={props.onEndTransform}
        />
      </Show>
    </div>
  );
}

interface CanvasPdfLassoOverlayProps {
  selection: PdfLassoSelection;
  displayedBounds?: LassoBounds | null;
  isTransforming?: boolean;
  scale: number;
  offsetX?: number;
  offsetY?: number;
  onStartMove: (e: PointerEvent) => void;
  onStartResize: (corner: LassoResizeCorner, e: PointerEvent) => void;
  onMoveTransform: (e: PointerEvent) => void;
  onEndTransform: (e: PointerEvent) => void;
  onCopyText: () => void;
  onDuplicateAsText: () => void;
  onInsertAsText: () => void;
  onSwitchToBackgroundSnippet: () => void;
  onDismiss: () => void;
}

/**
 * Highlights PDF text spans captured by a Lasso loop and lets the user:
 * - Drag directly to lift & copy the text in its exact form, font size & width
 * - Drag corners (size) or left/right edges (width/wrap) directly
 * - Copy (both plain text + formatted Lasso clipboard), Duplicate, Edit as Text, or Switch to Background Image Cutout
 */
export function CanvasPdfLassoOverlay(props: CanvasPdfLassoOverlayProps) {
  const activeBounds = () => props.displayedBounds ?? props.selection.bounds;
  const leftPx = () => activeBounds().x * props.scale + (props.offsetX ?? 0);
  const topPx = () => activeBounds().y * props.scale + (props.offsetY ?? 0);
  const widthPx = () => Math.max(24, activeBounds().width * props.scale);
  const heightPx = () => Math.max(18, activeBounds().height * props.scale);
  const placeBarBelow = () => topPx() < 54;

  return (
    <div
      class="canvas-pdf-lasso-selection"
      classList={{ 'is-transforming': Boolean(props.isTransforming) }}
      style={{
        left: `${leftPx()}px`,
        top: `${topPx()}px`,
        width: `${widthPx()}px`,
        height: `${heightPx()}px`,
      }}
      onPointerDown={props.onStartMove}
      onPointerMove={props.onMoveTransform}
      onPointerUp={props.onEndTransform}
      onPointerCancel={props.onEndTransform}
      onDblClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        props.onInsertAsText();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Individual span highlight boxes (hidden while actively dragging lifted copy) */}
      <Show when={!props.isTransforming}>
        <For each={props.selection.spans}>
          {(span) => (
            <div
              class="canvas-pdf-lasso-highlight"
              style={{
                left: `${(span.x - props.selection.bounds.x) * props.scale}px`,
                top: `${(span.y - props.selection.bounds.y) * props.scale}px`,
                width: `${Math.max(2, span.width * props.scale)}px`,
                height: `${Math.max(4, span.height * props.scale)}px`,
                transform:
                  span.angle && Math.abs(span.angle) > 0.3
                    ? `rotate(${span.angle}deg)`
                    : undefined,
              }}
            />
          )}
        </For>
      </Show>

      <Show when={!props.isTransforming}>
        <div
          class="canvas-text-bar canvas-lasso-bar canvas-pdf-lasso-bar"
          classList={{ 'is-below': placeBarBelow() }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span
            class="clb-count"
            title={`PDF-Text (${Math.round(props.selection.fontSize)}px · Breite ${Math.round(props.selection.maxWidth)}px) — Zum Verschieben/Kopieren einfach ziehen, Ecken für Größe, Seiten für Breite`}
          >
            PDF-Text
          </span>

          <button
            type="button"
            class="ctb-btn ctb-text-btn"
            onClick={() => props.onCopyText()}
            title="Text in Form, Größe & Breite kopieren (Strg+C — auch als Klartext in Zwischenablage)"
          >
            <IconCopy size={13} />
            <span>Kopieren</span>
          </button>

          <button
            type="button"
            class="ctb-btn"
            onClick={() => props.onDuplicateAsText()}
            title="Als bewegliche Textkopie auf Seite duplizieren (Strg+D)"
            aria-label="Duplizieren"
          >
            <IconPlus size={13} />
          </button>

          <button
            type="button"
            class="ctb-btn"
            onClick={() => props.onInsertAsText()}
            title="Als bearbeitbares Textfeld öffnen (exakte Größe & Breite)"
            aria-label="Als Textfeld bearbeiten"
          >
            <IconText size={13} />
          </button>

          <button
            type="button"
            class="ctb-btn"
            onClick={() => props.onSwitchToBackgroundSnippet()}
            title="Stattdessen Hintergrund-Bild-Ausschnitt dieses Bereichs auswählen"
            aria-label="Als Bild-Ausschnitt"
          >
            <IconImage size={13} />
          </button>

          <button
            type="button"
            class="ctb-btn"
            onClick={() => props.onDismiss()}
            title="Auswahl aufheben (Esc)"
            aria-label="Schließen"
          >
            <IconX size={13} />
          </button>
        </div>
      </Show>

      {/* Proportional Corner Resize Handles (Größe) */}
      <button
        type="button"
        class="resize-handle is-nw"
        aria-label="PDF-Text oben links skalieren"
        onPointerDown={(e) => props.onStartResize('nw', e)}
        onPointerMove={props.onMoveTransform}
        onPointerUp={props.onEndTransform}
        onPointerCancel={props.onEndTransform}
      />
      <button
        type="button"
        class="resize-handle is-ne"
        aria-label="PDF-Text oben rechts skalieren"
        onPointerDown={(e) => props.onStartResize('ne', e)}
        onPointerMove={props.onMoveTransform}
        onPointerUp={props.onEndTransform}
        onPointerCancel={props.onEndTransform}
      />
      <button
        type="button"
        class="resize-handle is-sw"
        aria-label="PDF-Text unten links skalieren"
        onPointerDown={(e) => props.onStartResize('sw', e)}
        onPointerMove={props.onMoveTransform}
        onPointerUp={props.onEndTransform}
        onPointerCancel={props.onEndTransform}
      />
      <button
        type="button"
        class="resize-handle is-se"
        aria-label="PDF-Text unten rechts skalieren"
        onPointerDown={(e) => props.onStartResize('se', e)}
        onPointerMove={props.onMoveTransform}
        onPointerUp={props.onEndTransform}
        onPointerCancel={props.onEndTransform}
      />

      {/* Side Width Handles (Breite & Zeilenumbruch) */}
      <button
        type="button"
        class="resize-handle is-edge-w"
        title="Textbreite links anpassen"
        aria-label="Textbreite links anpassen"
        onPointerDown={(e) => props.onStartResize('w', e)}
        onPointerMove={props.onMoveTransform}
        onPointerUp={props.onEndTransform}
        onPointerCancel={props.onEndTransform}
      />
      <button
        type="button"
        class="resize-handle is-edge-e"
        title="Textbreite rechts anpassen"
        aria-label="Textbreite rechts anpassen"
        onPointerDown={(e) => props.onStartResize('e', e)}
        onPointerMove={props.onMoveTransform}
        onPointerUp={props.onEndTransform}
        onPointerCancel={props.onEndTransform}
      />
    </div>
  );
}

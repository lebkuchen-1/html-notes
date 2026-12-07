import { createMemo, createSignal, For, Show } from 'solid-js';
import type { CanvasImageItem } from '../types';
import type { PdfLassoSelection } from '../utils/lasso';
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

export type LassoResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

const LASSO_RECOLOR_SWATCHES = [
  { value: 'auto', label: 'Tinte (Auto)' },
  { value: '#4f46e5', label: 'Indigo' },
  { value: '#2563eb', label: 'Blau' },
  { value: '#dc2626', label: 'Rot' },
  { value: '#059669', label: 'Smaragd' },
  { value: '#ea580c', label: 'Orange' },
  { value: '#9333ea', label: 'Violett' },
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
  hasColorableItems: boolean;
  paperIsDark: boolean;
  isTransforming: boolean;
  singleSelectedImage?: CanvasImageItem | null;
  multiImagesOnPage?: boolean;
  onEditSingleText?: () => void;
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

  const placeBarBelow = () => props.topPx < 54;

  const isSingleText = () =>
    (props.textCount ?? 0) === 1 &&
    (props.strokeCount ?? 0) === 0 &&
    (props.imageCount ?? 0) === 0;

  const isSingleImage = () =>
    (props.imageCount ?? 0) === 1 &&
    (props.strokeCount ?? 0) === 0 &&
    (props.textCount ?? 0) === 0 &&
    Boolean(props.singleSelectedImage);

  const countLabel = createMemo(() => {
    if (isSingleText()) return '1 Text';
    if (isSingleImage()) return '1 Bild';
    return props.itemCount === 1 ? '1 Element' : `${props.itemCount} Elemente`;
  });

  const countTooltip = createMemo(() => {
    const parts: string[] = [];
    const sc = props.strokeCount ?? 0;
    const tc = props.textCount ?? 0;
    const ic = props.imageCount ?? 0;
    if (sc > 0) parts.push(sc === 1 ? '1 Strich/Form' : `${sc} Striche/Formen`);
    if (tc > 0) parts.push(tc === 1 ? '1 Text' : `${tc} Texte`);
    if (ic > 0) parts.push(ic === 1 ? '1 Bild' : `${ic} Bilder`);
    const breakdown = parts.length > 0 ? `${parts.join(' · ')} — ` : '';
    return `${breakdown}zum Verschieben in den Rahmen ziehen`;
  });

  return (
    <div
      class="canvas-lasso-selection"
      classList={{ 'is-transforming': props.isTransforming }}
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

          <Show when={isSingleImage()}>
            <button
              type="button"
              class="ctb-btn"
              classList={{ 'is-active': imageMenuOpen() }}
              onClick={() => {
                setColorPickerOpen(false);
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
            title="Auswahl duplizieren (Strg+D)"
            aria-label="Duplizieren"
          >
            <IconPlus size={13} />
          </button>

          <button
            type="button"
            class="ctb-btn"
            onClick={() => props.onCopy()}
            title="Auswahl kopieren (Strg+C)"
            aria-label="Kopieren"
          >
            <IconCopy size={13} />
          </button>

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

          <button
            type="button"
            class="ctb-btn is-confirm"
            onClick={() => props.onDismiss()}
            title="Auswahl aufheben (Esc)"
            aria-label="Fertig"
          >
            <IconCheck size={13} />
          </button>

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

      {/* Proportional Corner Resize Handles */}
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
    </div>
  );
}

interface CanvasPdfLassoOverlayProps {
  selection: PdfLassoSelection;
  scale: number;
  offsetX?: number;
  offsetY?: number;
  onCopyText: () => void;
  onInsertAsText: () => void;
  onDismiss: () => void;
}

/** Highlights PDF text spans captured by a Lasso loop and offers 1-tap Copy or Insert as Canvas Text */
export function CanvasPdfLassoOverlay(props: CanvasPdfLassoOverlayProps) {
  const leftPx = () => props.selection.bounds.x * props.scale + (props.offsetX ?? 0);
  const topPx = () => props.selection.bounds.y * props.scale + (props.offsetY ?? 0);
  const widthPx = () => Math.max(24, props.selection.bounds.width * props.scale);
  const heightPx = () => Math.max(18, props.selection.bounds.height * props.scale);
  const placeBarBelow = () => topPx() < 54;

  return (
    <div
      class="canvas-pdf-lasso-selection"
      style={{
        left: `${leftPx()}px`,
        top: `${topPx()}px`,
        width: `${widthPx()}px`,
        height: `${heightPx()}px`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Individual span highlight boxes inside the captured bounding area */}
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

      <div
        class="canvas-text-bar canvas-lasso-bar canvas-pdf-lasso-bar"
        classList={{ 'is-below': placeBarBelow() }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span class="clb-count" title={props.selection.text}>
          PDF-Text
        </span>

        <button
          type="button"
          class="ctb-btn ctb-text-btn"
          onClick={() => props.onCopyText()}
          title="PDF-Text in die Zwischenablage kopieren (Strg+C)"
        >
          <IconCopy size={13} />
          <span>Kopieren</span>
        </button>

        <button
          type="button"
          class="ctb-btn"
          onClick={() => props.onInsertAsText()}
          title="Als bearbeitbares Textfeld auf der Seite einfügen"
          aria-label="Als Textfeld einfügen"
        >
          <IconText size={13} />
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
    </div>
  );
}

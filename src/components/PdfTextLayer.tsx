import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import type { PdfTextSpan } from '../types';
import { IconCopy } from './Icons';

interface PdfTextLayerProps {
  spans: readonly PdfTextSpan[];
  scale: number;
  offsetX?: number;
  offsetY?: number;
  interactive: boolean;
  onCopyText?: (text: string) => void;
  /** Called on a collapsed click (no text drag-selection) so Canvas texts/images above the PDF stay tappable */
  onCollapsedClick?: (clientX: number, clientY: number) => void;
}

interface MeasuredSpan {
  span: PdfTextSpan;
  scaleX: number;
  needsTrailingSpace: boolean;
  needsLineBreak: boolean;
}

let sharedMeasureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (sharedMeasureCtx) return sharedMeasureCtx;
  if (typeof document === 'undefined') return null;
  sharedMeasureCtx = document.createElement('canvas').getContext('2d');
  return sharedMeasureCtx;
}

function computeSpanScaleX(str: string, fontSize: number, targetWidth: number): number {
  const ctx = getMeasureCtx();
  if (!ctx || !str || targetWidth <= 0.5) return 1;
  ctx.font = `${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  const measured = ctx.measureText(str).width;
  if (!Number.isFinite(measured) || measured <= 0.5) return 1;
  return Math.max(0.45, Math.min(2.6, targetWidth / measured));
}

export async function copyPlainTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback (important on iPadOS / non-HTTPS local dev)
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function PdfTextLayer(props: PdfTextLayerProps) {
  let layerRef: HTMLDivElement | undefined;
  const [floatingCopy, setFloatingCopy] = createSignal<{
    left: number;
    top: number;
    text: string;
  } | null>(null);

  const measuredSpans = createMemo<MeasuredSpan[]>(() => {
    const list = props.spans;
    if (!props.interactive || list.length === 0) return [];
    const out: MeasuredSpan[] = new Array(list.length);
    for (let i = 0; i < list.length; i++) {
      const curr = list[i];
      const next = i + 1 < list.length ? list[i + 1] : null;
      const scaleX = computeSpanScaleX(curr.str, curr.fontSize, curr.width);

      let needsLineBreak = Boolean(curr.hasEOL);
      let needsTrailingSpace = false;

      if (next && !needsLineBreak) {
        const yDiff = Math.abs(next.y - curr.y);
        const lineThreshold = Math.max(curr.fontSize, next.fontSize) * 0.55;
        if (yDiff > lineThreshold) {
          needsLineBreak = true;
        } else {
          const gap = next.x - (curr.x + curr.width);
          const alreadySpaced = /\s$/.test(curr.str) || /^\s/.test(next.str);
          if (!alreadySpaced && gap > curr.fontSize * 0.16) {
            needsTrailingSpace = true;
          }
        }
      }

      out[i] = {
        span: curr,
        scaleX,
        needsTrailingSpace,
        needsLineBreak,
      };
    }
    return out;
  });

  // Track active browser text selection inside this PDF text layer to offer a 1-tap Copy button
  createEffect(() => {
    if (!props.interactive) {
      setFloatingCopy(null);
      return;
    }

    const updateSelectionPopup = () => {
      const container = layerRef;
      if (!container) {
        setFloatingCopy(null);
        return;
      }
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setFloatingCopy(null);
        return;
      }
      const anchorIn = Boolean(sel.anchorNode && container.contains(sel.anchorNode));
      const focusIn = Boolean(sel.focusNode && container.contains(sel.focusNode));
      if (!anchorIn && !focusIn) {
        setFloatingCopy(null);
        return;
      }
      const selectedText = sel.toString().replace(/[ \t]+\n/g, '\n').trim();
      if (!selectedText) {
        setFloatingCopy(null);
        return;
      }

      const range = sel.getRangeAt(0);
      const selRect = range.getBoundingClientRect();
      const layerRect = container.getBoundingClientRect();
      if (selRect.width === 0 && selRect.height === 0) {
        setFloatingCopy(null);
        return;
      }

      const left = Math.max(
        48,
        Math.min(
          Math.max(48, layerRect.width - 48),
          selRect.left - layerRect.left + selRect.width / 2
        )
      );
      const rawTop = selRect.top - layerRect.top - 36;
      const top = rawTop < 8 ? selRect.bottom - layerRect.top + 8 : rawTop;
      setFloatingCopy({ left, top, text: selectedText });
    };

    document.addEventListener('selectionchange', updateSelectionPopup);
    onCleanup(() => {
      document.removeEventListener('selectionchange', updateSelectionPopup);
      setFloatingCopy(null);
    });
  });

  const handleCopyClick = async (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const current = floatingCopy();
    if (!current) return;
    const ok = await copyPlainTextToClipboard(current.text);
    if (ok) {
      props.onCopyText?.(current.text);
    }
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // ignore
    }
    setFloatingCopy(null);
  };

  let downPos: { x: number; y: number } | null = null;

  return (
    <Show when={props.interactive && props.spans.length > 0}>
      <div
        ref={layerRef}
        class="pdf-text-layer"
        onPointerDown={(e) => {
          downPos = { x: e.clientX, y: e.clientY };
        }}
        onClick={(e) => {
          const moved = downPos
            ? Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y)
            : 0;
          downPos = null;
          if (moved > 5) return;
          const sel = window.getSelection();
          if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
          props.onCollapsedClick?.(e.clientX, e.clientY);
        }}
      >
        <For each={measuredSpans()}>
          {(entry) => {
            const left = () => entry.span.x * props.scale + (props.offsetX ?? 0);
            const top = () => entry.span.y * props.scale + (props.offsetY ?? 0);
            const fontSize = () => Math.max(3, entry.span.fontSize * props.scale);
            const transform = () => {
              const sx = entry.scaleX.toFixed(4);
              if (entry.span.angle && Math.abs(entry.span.angle) > 0.3) {
                return `rotate(${entry.span.angle}deg) scaleX(${sx})`;
              }
              return `scaleX(${sx})`;
            };

            return (
              <>
                <span
                  class="pdf-text-span"
                  style={{
                    left: `${left()}px`,
                    top: `${top()}px`,
                    'font-size': `${fontSize()}px`,
                    transform: transform(),
                  }}
                >
                  {entry.span.str}
                  {entry.needsTrailingSpace ? ' ' : ''}
                </span>
                <Show when={entry.needsLineBreak}>
                  <br class="pdf-text-eol" />
                </Show>
              </>
            );
          }}
        </For>

        <Show when={floatingCopy()}>
          {(popup) => (
            <button
              type="button"
              class="pdf-selection-copy-btn"
              style={{
                left: `${popup().left}px`,
                top: `${popup().top}px`,
              }}
              onPointerDown={(e) => {
                // Keep native selection intact until click completes
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => void handleCopyClick(e)}
              title="Ausgewählten PDF-Text kopieren (Strg+C)"
            >
              <IconCopy size={13} />
              <span>Kopieren</span>
            </button>
          )}
        </Show>
      </div>
    </Show>
  );
}

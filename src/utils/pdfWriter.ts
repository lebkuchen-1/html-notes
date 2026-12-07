import type { CanvasPage } from '../types';
import { getCanvasFontCss, layoutCanvasTextLines } from './canvasRenderer';

/**
 * Minimal, zero-dependency PDF 1.4 binary writer for single-page and multi-page
 * exports (JPEG / DCTDecode streams + optional invisible searchable/copyable text layer).
 *
 * Works completely offline across desktop browsers and iPadOS Safari without
 * external PDF libraries.
 */

export interface PdfExportTextRun {
  /** UTF-16 text content (encoded to WinAnsi with German/European character support) */
  text: string;
  /** Baseline start X in PDF points (origin bottom-left of page) */
  xPt: number;
  /** Baseline start Y in PDF points (origin bottom-left of page) */
  yPt: number;
  /** Visual width in PDF points (used for accurate horizontal text scaling Tz) */
  widthPt: number;
  /** Font size in PDF points */
  fontSizePt: number;
  /** Optional clockwise screen rotation in degrees */
  angleDeg?: number;
}

export interface PdfImagePage {
  /** Page width in PDF points (72 pt = 1 inch) */
  widthPt: number;
  /** Page height in PDF points (72 pt = 1 inch) */
  heightPt: number;
  /** Raw JPEG bytes (baseline DCT) */
  jpegBytes: Uint8Array;
  /** Encoded image pixel width */
  pixelWidth: number;
  /** Encoded image pixel height */
  pixelHeight: number;
  /** Optional invisible selectable/copyable text runs (3 Tr) */
  textRuns?: PdfExportTextRun[];
}

const encoder = new TextEncoder();

function encodeAscii(str: string): Uint8Array {
  return encoder.encode(str);
}

function fmtNum(n: number): string {
  return Number.isFinite(n) ? Number(n.toFixed(2)).toString() : '0';
}

function padOffset(offset: number): string {
  return String(offset).padStart(10, '0');
}

// Unicode -> Windows-1252 (PDF WinAnsiEncoding) mapping for code points > 0xFF
const WIN_ANSI_EXTRA_MAP: Record<number, number> = {
  0x20ac: 0x80, // €
  0x201a: 0x82, // ‚
  0x0192: 0x83, // ƒ
  0x201e: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86, // †
  0x2021: 0x87, // ‡
  0x02c6: 0x88, // ˆ
  0x2030: 0x89, // ‰
  0x0160: 0x8a, // Š
  0x2039: 0x8b, // ‹
  0x0152: 0x8c, // Œ
  0x017d: 0x8e, // Ž
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98, // ˜
  0x2122: 0x99, // ™
  0x0161: 0x9a, // š
  0x203a: 0x9b, // ›
  0x0153: 0x9c, // œ
  0x017e: 0x9e, // ž
  0x0178: 0x9f, // Ÿ
};

function normalizeTextForPdf(raw: string): string {
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/\ufb00/g, 'ff')
    .replace(/\ufb01/g, 'fi')
    .replace(/\ufb02/g, 'fl')
    .replace(/\ufb03/g, 'ffi')
    .replace(/\ufb04/g, 'ffl')
    .replace(/[\r\n\t]+/g, ' ');
}

function encodeWinAnsiPdfLiteral(raw: string): string {
  const normalized = normalizeTextForPdf(raw);
  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    let byte: number;
    if (code >= 0x20 && code <= 0x7e) {
      if (code === 0x28 || code === 0x29 || code === 0x5c) {
        out += '\\' + normalized[i];
      } else {
        out += normalized[i];
      }
      continue;
    } else if (code >= 0xa0 && code <= 0xff) {
      byte = code;
    } else if (code in WIN_ANSI_EXTRA_MAP) {
      byte = WIN_ANSI_EXTRA_MAP[code];
    } else if (code === 0x2212) {
      // Unicode minus -> ASCII hyphen-minus
      out += '-';
      continue;
    } else {
      // Fallback: strip combining diacritics / map non-WinAnsi chars cleanly
      const base = normalized[i].normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
      if (base.length > 0 && base.charCodeAt(0) >= 0x20 && base.charCodeAt(0) <= 0x7e) {
        for (let k = 0; k < base.length; k++) {
          const ch = base[k];
          out += ch === '(' || ch === ')' || ch === '\\' ? '\\' + ch : ch;
        }
      } else {
        out += ' ';
      }
      continue;
    }
    out += '\\' + byte.toString(8).padStart(3, '0');
  }
  return out;
}

function estimateHelveticaWidthPt(text: string, fontSizePt: number): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === ' ' || c === 'i' || c === 'l' || c === 'I' || c === '.' || c === ',' || c === ':' || c === ';' || c === '!' || c === "'" || c === '|') {
      units += 0.27;
    } else if (c === 'f' || c === 'j' || c === 'r' || c === 't' || c === '(' || c === ')' || c === '[' || c === ']' || c === '-') {
      units += 0.34;
    } else if (c === 'm' || c === 'w' || c === 'M' || c === 'W' || c === 'Ö' || c === 'Ü' || c === 'Ä' || c === 'Q' || c === 'G' || c === 'O') {
      units += 0.78;
    } else if (c >= 'A' && c <= 'Z') {
      units += 0.66;
    } else {
      units += 0.54;
    }
  }
  return Math.max(0.5, units * fontSizePt);
}

function buildTextLayerStream(runs: PdfExportTextRun[]): string {
  if (runs.length === 0) return '';
  const parts: string[] = ['BT\n3 Tr\n'];
  for (const run of runs) {
    const clean = run.text;
    if (!clean || clean.length === 0) continue;
    const fontSize = Math.max(2, Math.min(400, run.fontSizePt));
    const encoded = encodeWinAnsiPdfLiteral(clean);
    if (encoded.length === 0) continue;

    const estW = estimateHelveticaWidthPt(clean, fontSize);
    const tz =
      run.widthPt > 0.5 && estW > 0.5
        ? Math.max(35, Math.min(280, (run.widthPt / estW) * 100))
        : 100;

    parts.push(`/F1 ${fmtNum(fontSize)} Tf\n`);
    parts.push(`${fmtNum(tz)} Tz\n`);
    if (run.angleDeg && Math.abs(run.angleDeg) > 0.3) {
      const rad = (-run.angleDeg * Math.PI) / 180;
      const cos = fmtNum(Math.cos(rad));
      const sin = fmtNum(Math.sin(rad));
      const negSin = fmtNum(-Math.sin(rad));
      parts.push(`${cos} ${sin} ${negSin} ${cos} ${fmtNum(run.xPt)} ${fmtNum(run.yPt)} Tm\n`);
    } else {
      parts.push(`1 0 0 1 ${fmtNum(run.xPt)} ${fmtNum(run.yPt)} Tm\n`);
    }
    parts.push(`(${encoded}) Tj\n`);
  }
  parts.push('ET\n');
  return parts.join('');
}

/**
 * Collects invisible PDF text runs for both an imported PDF background's preserved textLayer
 * and any CanvasTextItems on the page, mapped accurately from logical canvas coordinates
 * into PDF page points (bottom-left origin).
 */
export function collectPdfTextRunsForRegion(
  page: CanvasPage,
  srcRect: { x: number; y: number; width: number; height: number },
  destRectPt: { xPt: number; yTopPt: number; widthPt: number; heightPt: number },
  pageHeightPt: number,
  measureCtx?: CanvasRenderingContext2D | null
): PdfExportTextRun[] {
  const runs: PdfExportTextRun[] = [];
  const scaleX = destRectPt.widthPt / Math.max(1, srcRect.width);
  const scaleY = destRectPt.heightPt / Math.max(1, srcRect.height);
  const srcRight = srcRect.x + srcRect.width;
  const srcBottom = srcRect.y + srcRect.height;

  // 1. Preserved PDF background text layer (only present if backgroundImage wasn't filtered out)
  const bgSpans = page.backgroundImage?.textLayer;
  if (bgSpans && bgSpans.length > 0) {
    for (const span of bgSpans) {
      if (!span.str) continue;
      // Skip spans completely outside the exported source region
      if (
        span.x + span.width < srcRect.x - 4 ||
        span.x > srcRight + 4 ||
        span.y + span.height < srcRect.y - 4 ||
        span.y > srcBottom + 4
      ) {
        continue;
      }

      const angleDeg = span.angle ?? 0;
      const angleRad = (angleDeg * Math.PI) / 180;
      const ascent = span.fontSize * 0.85;
      const baselineX = span.x - Math.sin(angleRad) * ascent;
      const baselineY = span.y + Math.cos(angleRad) * ascent;

      const xPt = destRectPt.xPt + (baselineX - srcRect.x) * scaleX;
      const yTopPt = destRectPt.yTopPt + (baselineY - srcRect.y) * scaleY;
      const yPt = pageHeightPt - yTopPt;
      const fontSizePt = Math.max(2, span.fontSize * scaleY);
      const widthPt = Math.max(1, span.width * scaleX);

      runs.push({
        text: span.str,
        xPt,
        yPt,
        widthPt,
        fontSizePt,
        ...(Math.abs(angleDeg) > 0.3 ? { angleDeg } : {}),
      });
    }
  }

  // 2. Canvas text items (only present if texts layer wasn't filtered out)
  if (page.texts.length > 0) {
    let ctx = measureCtx ?? null;
    if (!ctx && typeof document !== 'undefined') {
      ctx = document.createElement('canvas').getContext('2d');
    }

    for (const item of page.texts) {
      if (!item.text.trim()) continue;
      const lines = ctx ? layoutCanvasTextLines(ctx, item) : item.text.split('\n');
      const lineHeight = item.fontSize * 1.35;

      if (ctx) {
        ctx.save();
        ctx.font = getCanvasFontCss(item);
      }

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;
        const lineTopY = item.y + i * lineHeight;
        const lineW = ctx
          ? Math.max(4, ctx.measureText(line).width)
          : Math.max(4, line.length * item.fontSize * 0.56);

        if (
          item.x + lineW < srcRect.x - 4 ||
          item.x > srcRight + 4 ||
          lineTopY + lineHeight < srcRect.y - 4 ||
          lineTopY > srcBottom + 4
        ) {
          continue;
        }

        const baselineY = lineTopY + item.fontSize * 0.85;
        const xPt = destRectPt.xPt + (item.x - srcRect.x) * scaleX;
        const yTopPt = destRectPt.yTopPt + (baselineY - srcRect.y) * scaleY;
        const yPt = pageHeightPt - yTopPt;
        const fontSizePt = Math.max(2, item.fontSize * scaleY);
        const widthPt = Math.max(1, lineW * scaleX);

        runs.push({
          text: line,
          xPt,
          yPt,
          widthPt,
          fontSizePt,
        });
      }

      if (ctx) {
        ctx.restore();
      }
    }
  }

  return runs;
}

export function buildPdfFromJpegPages(pages: PdfImagePage[]): Blob {
  if (pages.length === 0) {
    throw new Error('Mindestens eine Seite ist für den PDF-Export erforderlich.');
  }

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const offsets: number[] = [0]; // object 0 is the free head entry

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteLength += bytes.length;
  };

  const pushStr = (str: string) => {
    pushBytes(encodeAscii(str));
  };

  // PDF 1.4 header + binary marker comment
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a])); // %PDF-1.4\n
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // binary comment\n

  const hasAnyText = pages.some((p) => (p.textRuns?.length ?? 0) > 0);
  const fontObjId = hasAnyText ? 3 : null;
  const firstPageObjId = hasAnyText ? 4 : 3;

  // Object numbering:
  // 1: Catalog
  // 2: Pages
  // [3: Shared Helvetica WinAnsi Font when any page has textRuns]
  // For page i (0-based):
  //   pageObjId    = firstPageObjId + i * 3
  //   imgObjId     = firstPageObjId + i * 3 + 1
  //   contentObjId = firstPageObjId + i * 3 + 2
  const pageObjIds = pages.map((_, i) => firstPageObjId + i * 3);

  // 1 0 obj — Catalog
  offsets.push(byteLength);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2 0 obj — Pages
  offsets.push(byteLength);
  const kidsRef = pageObjIds.map((id) => `${id} 0 R`).join(' ');
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${kidsRef}] /Count ${pages.length} >>\nendobj\n`);

  // Optional 3 0 obj — Standard Type1 Helvetica Font with WinAnsiEncoding (supports German umlauts, €, etc.)
  if (fontObjId !== null) {
    offsets.push(byteLength);
    pushStr(
      `${fontObjId} 0 obj\n` +
        `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\n` +
        `endobj\n`
    );
  }

  // Page + Image + Content objects
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const pageId = firstPageObjId + i * 3;
    const imgId = firstPageObjId + i * 3 + 1;
    const contentId = firstPageObjId + i * 3 + 2;
    const wPt = fmtNum(Math.max(1, p.widthPt));
    const hPt = fmtNum(Math.max(1, p.heightPt));
    const pageHasText = fontObjId !== null && (p.textRuns?.length ?? 0) > 0;
    const fontRes = pageHasText ? ` /Font << /F1 ${fontObjId} 0 R >>` : '';

    // Page object
    offsets.push(byteLength);
    pushStr(
      `${pageId} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] ` +
        `/Resources << /XObject << /Im0 ${imgId} 0 R >>${fontRes} >> ` +
        `/Contents ${contentId} 0 R >>\n` +
        `endobj\n`
    );

    // Image XObject
    offsets.push(byteLength);
    pushStr(
      `${imgId} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image ` +
        `/Width ${Math.max(1, Math.round(p.pixelWidth))} ` +
        `/Height ${Math.max(1, Math.round(p.pixelHeight))} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
        `/Filter /DCTDecode /Length ${p.jpegBytes.length} >>\n` +
        `stream\n`
    );
    pushBytes(p.jpegBytes);
    pushStr('\nendstream\nendobj\n');

    // Content stream: full-bleed page image + optional invisible selectable/copyable text layer (3 Tr)
    const textLayerStr = pageHasText ? buildTextLayerStream(p.textRuns!) : '';
    const contentStr = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n${textLayerStr}`;
    const contentBytes = encodeAscii(contentStr);
    offsets.push(byteLength);
    pushStr(
      `${contentId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`
    );
    pushBytes(contentBytes);
    pushStr('endstream\nendobj\n');
  }

  // Cross-reference table
  const xrefStart = byteLength;
  const totalObjects = offsets.length;
  pushStr(`xref\n0 ${totalObjects}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id < totalObjects; id++) {
    pushStr(`${padOffset(offsets[id])} 00000 n \n`);
  }

  // Trailer
  pushStr(
    `trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\n` +
      `startxref\n${xrefStart}\n%%EOF\n`
  );

  // Merge chunks into a single Uint8Array for Blob creation
  const out = new Uint8Array(byteLength);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return new Blob([out], { type: 'application/pdf' });
}

export async function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
  quality = 0.92
): Promise<Uint8Array> {
  const clampedQ = Math.max(0.5, Math.min(1, quality));
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/jpeg', clampedQ);
  });
  if (blob) {
    const buf = await blob.arrayBuffer();
    return new Uint8Array(buf);
  }

  // Fallback via data URL
  const dataUrl = canvas.toDataURL('image/jpeg', clampedQ);
  const base64 = dataUrl.split(',')[1] ?? '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg',
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        try {
          const dataUrl = canvas.toDataURL(mimeType, quality);
          const base64 = dataUrl.split(',')[1] ?? '';
          const bin = atob(base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
          }
          resolve(new Blob([bytes], { type: mimeType }));
        } catch (err) {
          reject(err);
        }
      },
      mimeType,
      quality
    );
  });
}

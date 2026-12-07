# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-12-07 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Textbasierte PDFs erhalten & kopierbar machen (`src/types.ts`, `src/utils/storage.ts`, `src/utils/pageImport.ts`, `src/components/PdfTextLayer.tsx`, `src/utils/pdfWriter.ts`, `src/utils/pagesExport.ts`, `src/utils/infiniteExport.ts`, `src/store/notesStore.ts`):**
   - **PDF-Import:** `importPdfAsPages` extrahiert zusätzlich per `pdfPage.getTextContent()` alle positionierten Text-Spans (`PdfTextSpan[]` inkl. Größe, Rotation & Zeilenumbrüchen) in logischen Seitenkoordinaten und speichert sie in `page.backgroundImage.textLayer` (inkl. IndexedDB-, Cloud-Sync- & Normalisierungs-Persistenz; `PDF · Text`-Badge im Seitenkopf).
   - **Direktes Markieren & Kopieren im Canvas:** Neue `<PdfTextLayer>`-Komponente rendert eine pixelgenau ausgerichtete, transparente native Textebene im `Auswählen`-Werkzeug (Seiten- & Unendlich-Modus, iPadOS-Touch-Guard-sicher) mit schwebendem `Kopieren`-Button sowie Klick-Durchreichung für darüberliegende Canvas-Texte/Bilder.
   - **Kopieren per Lasso:** Einkreisen von PDF-Text im Lasso (wenn `Texte` aktiv ist) erfasst den Text in Lesereihenfolge (`selectPdfTextInLasso`), hebt alle Spans hervor und bietet 1-Tipp-`Kopieren` (`Strg+C`) sowie `Als Textfeld einfügen`.
   - **PDF-Export:** `pdfWriter.ts` bettet eine unsichtbare, durchsuch- und kopierbare PDF-1.4-Textebene (`3 Tr`, `/Helvetica` + `/WinAnsiEncoding` für deutsche Umlaute/Sonderzeichen + `Tz`-Skalierung) sowohl für importierten PDF-Text als auch für Canvas-Textfelder in Seiten- und Unendlich-PDF-Exporte ein.
2. **Verbesserte Text- & Bildauswahl im Lasso (`src/utils/lasso.ts`, `src/components/CanvasLassoOverlay.tsx`, `src/components/CanvasPageSheet.tsx`, `src/components/InfiniteCanvasView.tsx`):**
   - Deutlich zuverlässigeres Box-Hit-Testing (`isBoxSelectedByLasso` mit 3×3-Raster, Punkt-in-Box- & Kantenschnitt-Prüfung) sowie Tap-to-Select für Texte und Bilder.
   - Kontextuelle Aktionen direkt in der Lasso-Leiste: klare Typ-Anzeige (`1 Text`, `1 Bild`), direktes **Text bearbeiten** (Button & Doppelklick auf einzelnes Textfeld), automatisches Mitkopieren von Text in die System-Zwischenablage sowie inline **Bild-Optionen** (Deckkraft-Regler & Vordergrund/Hintergrund) für einzelne ausgewählte Bilder.
3. **Ebenenauswahl im Lasso (`src/components/DrawingCanvas.tsx`, `src/utils/lasso.ts`, `src/styles.css`):**
   - 4 Ebenen-Filter analog zum Exportdialog (**`Stift & Formen`**, **`Textmarker`**, **`Texte`**, **`Bilder`**), persistent in `localStorage` (`solid-notes:lasso-layers`).
   - Direkt als 1-Tipp-Chips in der Zeichenleiste bei aktivem Lasso UND jederzeit über den neuen Lasso-Split-Button mit Popover (inkl. Filter-Punkt & Zurücksetzen-Button).

## Offene Punkte
- Keine offenen Punkte.

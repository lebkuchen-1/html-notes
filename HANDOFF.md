# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-12-07 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Textbasierte PDFs erhalten & kopierbar (`src/types.ts`, `src/utils/storage.ts`, `src/utils/pageImport.ts`, `src/components/PdfTextLayer.tsx`, `src/utils/pdfWriter.ts`, `src/utils/pagesExport.ts`, `src/utils/infiniteExport.ts`, `src/store/notesStore.ts`):**
   - Extrahiert `PdfTextSpan[]` beim PDF-Import (`getTextContent()`), stellt im `Auswählen`-Werkzeug eine native Textauswahl-Ebene bereit und bettet beim PDF-Export (Seiten- & Unendlich-Modus) eine unsichtbare, durchsuch- und kopierbare PDF-1.4-Textebene (`3 Tr`, `/WinAnsiEncoding`) ein.
2. **Hintergrund (PDFs & Hintergrundbilder) per Lasso ausschneiden & kopieren (`src/utils/canvasRenderer.ts`, `src/utils/lasso.ts`, `src/components/CanvasLassoOverlay.tsx`, `src/components/DrawingCanvas.tsx`, `src/components/CanvasPageSheet.tsx`, `src/components/InfiniteCanvasView.tsx`):**
   - 5. Ebene **`Hintergrund`** im Lasso-Popover & als kontextueller Chip in der Werkzeugleiste (bei Seiten mit Hintergrundbild/PDF).
   - Schneidet den eingekreisten Bereich pixelgenau aus `page.backgroundImage` (`cropBackgroundImageRect`, berücksichtigt Contain-Layout auch bei erweiterten Seiten) — sowohl gemeinsam mit markierten Strichen/Texten/Bildern als auch automatisch beim Einkreisen reiner Grafik-/Diagrammbereiche auf PDF-/Bild-Seiten.
   - Direktes **Verschieben / Skalieren** hebt den Ausschnitt als bewegliches `CanvasImageItem` ab (Original-Hintergrund bleibt unberührt); **Kopieren (`Strg+C`)** + **Einfügen (`Strg+V`)** und **Duplizieren (`Strg+D`)** funktionieren seiten- und notizübergreifend. Auf PDF-Text-Auswahlen wechselt der **Als Bild**-Button per 1 Tipp zum Hintergrund-Ausschnitt.
3. **Text im Lasso in Form, Größe & Breite direkt verschieben, anpassen & kopieren (`src/utils/lasso.ts`, `src/components/CanvasLassoOverlay.tsx`, `src/components/CanvasPageSheet.tsx`, `src/components/InfiniteCanvasView.tsx`, `src/styles.css`):**
   - **Seitliche Breiten-Anfasser (`w` / `e`)** an Lasso- und PDF-Text-Rahmen ändern die Textbreite (`maxWidth`) mit 120Hz-Live-Zeilenumbruch (Form/Spaltenbreite ohne Schriftverzerrung), während die 4 Eck-Anfasser die Größe (`fontSize`) proportional skalieren.
   - **Inline Text-Stil-Popover (`Aa`)** direkt in der Lasso-Leiste für Fett (`B`), Schriftart (`Sans`/`Serif`/`Hand`/`Mono`) und Schriftgröße (`A-`/`A+`).
   - **PDF-Text im Lasso** erfasst die dominante Originalschriftgröße (`fontSize`), Spaltenbreite (`maxWidth`) und Zeilenform direkt aus den PDF-Spans: Ziehen oder Skalieren/Verbreitern hebt sofort eine formatgetreue Textkopie ab; **Kopieren (`Strg+C`)** legt sowohl Klartext in die System-Zwischenablage als auch das formatierte Textobjekt in die Lasso-Zwischenablage (`Einfügen` / `Strg+V` übernimmt Form, Größe & Breite exakt); **Duplizieren (`Strg+D`)** erstellt sofort eine bewegliche Kopie.

## Offene Punkte
- Keine offenen Punkte.

# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-11-28 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Handgeschriebene & erkannte Formen wie in GoodNotes (`src/utils/shapeRecognizer.ts`, `src/types.ts`, `src/utils/strokeCodec.ts`, `src/utils/canvasRenderer.ts`, `src/utils/lasso.ts`, `src/components/CanvasPageSheet.tsx`, `src/components/InfiniteCanvasView.tsx`, `src/components/DrawingCanvas.tsx`, `src/components/SettingsPage.tsx`, `src/components/Icons.tsx`, `src/styles.css`):**
   - **Freihand-Form-Werkzeug (`auto-shape`):** Neues Standard-Werkzeug oben im Formen-Popover — einfach freihand zeichnen, beim Absetzen (oder schon beim kurzen Halten) wird der Strich automatisch als saubere geometrische Form erkannt: **Linie, Pfeil (auch 1-Strich-Pfeil), Bogen/Kurve, offener Linienzug, Kreis (inkl. Überzeichnungs-Erkennung), Ellipse (auch gedreht), Quadrat, Rechteck (auch gedreht), Dreieck (inkl. rechtwinklig/gleichseitig), Raute, Viereck, Fünfeck & Sechseck** (unerkannter Freihand-Strich bleibt als sauberer Kuli-Strich erhalten).
   - **„Zeichnen & Halten“ direkt im Stift & Textmarker:** Stift oder Textmarker am Ende eines Strichs kurz stillhalten (~450 ms, mit Apple-Pencil-Mikrozitter-Filter) → schnappt mit kurzem Glüh-Impuls & Form-Badge live zur erkannten Form ein; solange der Stift nicht abgehoben wird, lässt sich die Form sofort live **strecken, ausrichten, skalieren & drehen** (Textmarker-Linien bleiben dabei in der Textmarker-Ebene unter der Tinte). Global & pro Notiz umschaltbar im Formen-Popover, Stift-Popover und in den Einstellungen (`drawAndHoldShapes`).
   - **GoodNotes-Form-Optionen & erweitertes Formen-Menü:** Neues klassisches **Dreieck**-Ziehwerkzeug, **`Füllung`** (sanfte halbtransparente Füllung geschlossener Formen), **`An Formen einrasten`** (magnetisches Andocken an Ecken & Endpunkte bestehender Formen mit visuellem Anker-Ring) sowie voller Support für `polygon`, `curve`, `filled`, `closed` und `shapeRotation` im HiDPI-Renderer, Radierer, Lasso und abwärtskompatiblen binären `strokeCodec` v2.

## Offene Punkte
- Praxistest auf dem iPad mit Apple Pencil für **Freihand-Form** (`auto-shape`), **Zeichnen & Halten** (Stift & Textmarker inkl. Live-Anpassung vor dem Abheben), **Füllung** und **An Formen einrasten** im Seiten- & Unendlich-Modus.

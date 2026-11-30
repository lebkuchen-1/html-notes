# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-11-30 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Seitliches gerades Scrollen im Seitenmodus (iPadOS WebKit) stabilisiert (`src/components/DrawingCanvas.tsx`, `src/styles.css`):**
   - Explizite reaktive Bühnenbreite (`stageContentWidthCss` via `max(100%, ${w}px)`) direkt auf `.canvas-scroll-content` und `.canvas-zoom-stage` statt verschachteltem `width: max-content` in Flex-Spalten (behebt WebKit-Cache-Bug, bei dem `scrollWidth` / horizontale Scrollbarkeit nach dynamischem Hineinzoomen erst nach Moduswechsel `Unendlich ↔ Seiten` neu berechnet wurde).
   - Veraltetes `-webkit-overflow-scrolling: touch` von `.canvas-viewport` entfernt und `touch-action: none` einheitlich auf `.canvas-viewport` gesetzt, damit Safaris nativer Touch-Pan-Recognizer nicht gegen den eigenen Richtungs-Scroll-Controller kämpft.
   - Subpixel-Akkumulatoren (`scrollLeftFloat` / `scrollTopFloat`) für 1-Finger-Scrollen und Momentum-Auslauf ergänzt (verhindert Verschlucken kleiner 120Hz-Deltas durch Safaris Integer-Rundung von `scrollLeft`) sowie sofortiges Aufräumen der `viewportEl`-Refs beim Wechsel in den Unendlich-Modus.

## Offene Punkte
- Praxistest auf dem iPad im Seitenmodus: nach dem Hineinzoomen direkt gerades seitliches Scrollen (ohne Umweg über den Unendlich-Modus) prüfen.

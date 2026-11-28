# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-11-28 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Laserpointer (Punkt & Linie) für Seiten- & Unendlich-Modus (`src/utils/laserPointer.ts`, `src/components/CanvasPageSheet.tsx`, `src/components/InfiniteCanvasView.tsx`, `src/components/DrawingCanvas.tsx`, `src/components/ColorPickerPopover.tsx`, `src/components/Icons.tsx`, `src/types.ts`, `src/styles.css`):**
   - **Zwei Modi (`Punkt` & `Linie`):**
     - **Punkt (`dot`):** Leuchtender Laserpunkt mit weiß-heißem Kern, Neon-Halo (Radialgradienten ohne langsames WebKit-`shadowBlur`), sanftem Pulsieren beim Halten, kurzer optischer Nachziehspur bei schneller Bewegung und weichem Ausblenden nach dem Abheben.
     - **Linie (`line`):** Nachleuchtende Laser-Spur (mehrere parallele Spuren möglich) mit 3-Pass-Neon-Strahl (Aura + Kernfarbe + weißer Kern), leuchtender Laserspitze beim Ziehen und progressiver Schweif-Auflösung vom Anfang zur Spitze (`Kurz` / `Mittel` / `Lang`).
   - **Vollständig flüchtig & 120Hz-optimiert:** Rendert ausschließlich auf dem bestehenden Live-Canvas in logischen/Welt-Koordinaten (bleibt beim Zoomen/Scrollen exakt verankert, 0% Idle-CPU nach Ausblenden), verändert niemals Notizdaten, Undo/Redo oder IndexedDB.
   - **Komfortable Bedienung:** Eigener Laserpointer-Split-Button + Popover in der Zeichenleiste, 1-Tipp-Umschalter `Punkt | Linie` direkt in der Toolbar bei aktivem Laserpointer, eigene persistierte Laser-Farbpalette (inkl. `laser`-Preset im Farbwähler) & Größenregler, Hover-Zielkreis am Desktop, Palm Rejection / 1-Finger-Scroll auf iPad sowie Tastenkürzel `L`.

## Offene Punkte
- Praxistest des Laserpointers (Punkt & Linie, Farb-/Größenwahl, Nachleuchtdauer) im Seiten- & Unendlich-Modus auf dem iPad (Apple Pencil & Touch) sowie Desktop.

# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-11-28 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Laserpointer (Punkt & Linie) für Seiten- & Unendlich-Modus (`src/utils/laserPointer.ts`, `src/components/CanvasPageSheet.tsx`, `src/components/InfiniteCanvasView.tsx`, `src/components/DrawingCanvas.tsx`, `src/components/ColorPickerPopover.tsx`, `src/components/Icons.tsx`, `src/types.ts`, `src/styles.css`):**
   - **Zwei Modi (`Punkt` & `Linie`):** Leuchtender Laserpunkt mit Puls-Halo & Bewegungs-Nachziehspur sowie nachleuchtende Laser-Spur (mehrere parallele Spuren, 3-Pass-Neon-Strahl ohne `shadowBlur`, progressive Schweif-Auflösung `Kurz`/`Mittel`/`Lang`).
   - **Bedienung:** Eigener Laserpointer-Split-Button + Dropdown-Popover in der Zeichenleiste, eigene persistierte Laser-Farbpalette & Größenregler, Hover-Zielkreis am Desktop sowie Tastenkürzel `L`.
2. **Präsentationsmodus „Nur Seite“ für Apple TV / AirPlay-Bildschirmsynchronisierung (`src/store/notesStore.ts`, `src/App.tsx`, `src/components/NoteHeader.tsx`, `src/components/DrawingCanvas.tsx`, `src/components/InfiniteCanvasView.tsx`, `src/styles.css`):**
   - **Start:** 1-Tipp Monitor-Button neben Vollbild im Header sowie Eintrag „Präsentationsmodus (Nur Seite)“ im Schnellmenü (`⋯`).
   - **Reine Seitenansicht:** Blendet Sidebar, Tabs, Header, Werkzeugleiste, Statuszeile, Seiten-Kopfzeilen, Seiten-Anhängen und Toasts komplett aus; zeigt im Seiten-Modus **nur die aktive Seite** bildschirmfüllend zentriert (`fit-to-viewport`) auf dunklem Hintergrund `#0b0d12` (inkl. Pinch-to-Zoom & 100%-Reset) sowie im Unendlich-Modus den kompletten bildschirmfüllenden Canvas.
   - **Ausblendbare Mini-Steuerung (`.present-hud`):** Kompakte schwebende Glas-Kapsel unten mit Laser Punkt/Linie, Stift, Textmarker, Radierer, Farbwähler, Undo, Seitenwechsel (`‹ N/M ›`), `Steuerung ausblenden` (`IconEyeOff` → 100 % reine Seite mit dezentem Eck-Hotspot unten rechts zum Einblenden) und `Beenden` (`Esc`). Tastenkürzel im Präsentationsmodus: `←`/`→`/`Leertaste` (Seiten), `L` (Laser), `H` (Steuerung ein/aus), `Esc` (Beenden).

## Offene Punkte
- Praxistest von Laserpointer (Punkt & Linie) und Präsentationsmodus („Nur Seite“ inkl. ausgeblendeter Steuerung) auf dem iPad mit Apple TV AirPlay-Bildschirmsynchronisierung sowie Desktop.

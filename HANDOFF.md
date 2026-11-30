# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-11-30 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Launcher-Tabs (`Grid` | `Ordnerliste`) mit gemeinsamer Sortierung auf der Startseite (`src/components/HomePage.tsx`, `src/styles.css`):**
   - Flache Grid-Ansicht und hierarchische Ordner-/Listenansicht (inkl. Unterordner & Notizen) zu einer einheitlichen Launcher-Sektion mit **Tab-Umschalter (`Grid` | `Ordnerliste`)** und **einem einzigen `Sortieren:`-Menü** (`Zuletzt bearbeitet`, `Nutzersortierung`, `Erstellungsdatum`, `Titel (A–Z)`) zusammengeführt.
   - **Tab `Ordnerliste`:** Zeigt beim ausgewählten Ordner die klickbare Breadcrumb-Leiste (`Alle Ordner › Eltern › Ausgewählter Ordner`) und darunter den vollständigen Baum aus Unterordnern und Notizen (analog zur Seitenleiste, inkl. `Alle einklappen`/`Alle aufklappen`, Suchfilter-Integration und Sortierung); bei `Alle Notizen` den kompletten Ordner-/Notizbaum inkl. `Ohne Ordner`; bei `Angepinnt`/`Ohne Ordner` eine kompakte Notizliste.
   - **Tab `Grid`:** Flache Kachelansicht mit Live-Vorschauen, `Nutzersortierung` (exakte Seitenleisten-/Drag-&-Drop-Reihenfolge) sowie optionalem `Inkl. Unterordner`/`Nur dieser Ordner`-Umschalter bei ausgewähltem Ordner mit Unterordnern.
   - Alle überflüssigen `Unterordner`-Knöpfe in Kopfzeile, Baumzeilen und Leerzustand entfernt.
   - Die Ordnerkarten in `.home-folders-grid` folgen konsistent der hierarchischen `sortOrder`-Sortierung.

## Offene Punkte
- Keine offenen Punkte.

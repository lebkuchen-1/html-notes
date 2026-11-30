# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-11-30 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Hierarchische Ordnerstruktur (inkl. Unterordner) für den ausgewählten Ordner auf der Startseite (`src/components/HomePage.tsx`, `src/styles.css`):**
   - Neuer Bereich **„Ordnerstruktur“** direkt unter den Ordnerkarten, sobald ein Ordner ausgewählt ist:
     - Klickbare **Breadcrumb-Leiste** (`Alle Ordner › Elternordner › Ausgewählter Ordner`) für schnelles Zurückspringen in der Hierarchie.
     - **Übersichtliche Baumliste** mit dem ausgewählten Ordner und allen rekursiven Unterordnern inkl. dezenter Baum-Führungslinien, Ein-/Ausklappen je Unterordner sowie `Alle einklappen`/`Alle aufklappen`.
     - Anzeige von Unterordner- und Notiz-Zählern (direkte Notizen vs. gesamt) sowie direkten Touch-/Apple-Pencil-sicheren Schnellaktionen (`+ Unterordner` mit Inline-Erstellung direkt unter der jeweiligen Zeile, `+ Notiz`).
   - Im Notiz-Filterbereich darunter optionaler Umschalter **`Inkl. Unterordner` / `Nur dieser Ordner`**, wenn der ausgewählte Ordner Unterordner enthält.
   - Die Ordnerkarten in `.home-folders-grid` werden nun konsistent in hierarchischer `sortOrder`-Reihenfolge dargestellt.

## Offene Punkte
- Keine offenen Punkte.

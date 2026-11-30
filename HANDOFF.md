# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-11-30 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Hierarchische Ordnerstruktur inkl. Unterordnern und Notizen für den ausgewählten Ordner auf der Startseite (`src/components/HomePage.tsx`, `src/styles.css`):**
   - Neuer Bereich **„Ordnerstruktur“** direkt unter den Ordnerkarten, sobald ein Ordner ausgewählt ist:
     - Klickbare **Breadcrumb-Leiste** (`Alle Ordner › Elternordner › Ausgewählter Ordner`) zum schnellen Zurückspringen in der Hierarchie.
     - **Übersichtliche Baumliste wie in der Seitenleiste:** zeigt den ausgewählten Ordner, alle rekursiven Unterordner und alle darin enthaltenen **Notizen** (sortiert nach `sortOrder`/Angepinnt/Änderungsdatum, mit Stift-/Text-/Unendlich-Icon, Pin-/Seiten-Badge und Datum — Klick öffnet die Notiz direkt).
     - Dezente Baum-Führungslinien, Ein-/Ausklappen je Unterordner (mit Unterordnern oder Notizen), `Alle einklappen`/`Alle aufklappen`, Suchfilter-Integration sowie Touch-/Apple-Pencil-sichere Schnellaktionen (`+ Unterordner` inline direkt unter der Zeile, `+ Notiz`).
   - Im Notiz-Filterbereich darunter optionaler Umschalter **`Inkl. Unterordner` / `Nur dieser Ordner`**, wenn der ausgewählte Ordner Unterordner enthält.
   - Die Ordnerkarten in `.home-folders-grid` folgen konsistent der hierarchischen `sortOrder`-Sortierung.

## Offene Punkte
- Keine offenen Punkte.

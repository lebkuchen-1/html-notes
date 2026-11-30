# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-11-30 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Automatisches Scrollen zum aktiven Tab in der Tab-Leiste (`src/components/NoteTabs.tsx`, `src/store/notesStore.ts`):**
   - Beim Anklicken, Öffnen, Erstellen, Duplizieren oder Aktivieren einer Notiz scrollt `.note-tabs-list` horizontal weich zum zugehörigen Tab.
2. **Aufgeräumte Tab-/Kopfleiste (`src/components/NoteTabs.tsx`, `src/components/NoteHeader.tsx`):**
   - Die festen Tabs **Übersicht** und **Karten** aus `NoteTabs.tsx` sowie die direkten **Karteikarten/Üben**- und **Präsentationsmodus**-Buttons aus der Kopfleiste (`NoteHeader.tsx`) entfernt.
   - Startseite & Karteikarten bleiben über das Seitenleisten-`⋯`-Menü erreichbar; **Präsentationsmodus**, **Karteikarten dieser Notiz** und **Im Canvas üben** bleiben im Notiz-Schnellmenü (`⋯`) erreichbar.

## Offene Punkte
- Keine offenen Punkte.

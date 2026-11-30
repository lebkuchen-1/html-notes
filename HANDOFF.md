# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-11-30 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Automatisches Scrollen zum aktiven Tab in der Tab-Leiste (`src/components/NoteTabs.tsx`, `src/store/notesStore.ts`):**
   - Beim Anklicken, Öffnen, Erstellen, Duplizieren oder Aktivieren einer Notiz (Startseite, Seitenleiste, Karteikarten-Sprung oder Tab-Leiste — auch beim erneuten Klick auf die bereits aktive Notiz) scrollt `.note-tabs-list` horizontal weich (`scrollTo({ left, behavior: 'smooth' })`, nur auf der Tab-Leiste selbst, iPadOS-sicher) zum zugehörigen Tab.
   - Vollständig außerhalb des Sichtbereichs liegende Tabs werden mittig in die Tab-Leiste gerückt; nur teilweise angeschnittene Tabs werden mit Randabstand ins Sichtfeld geschoben; bereits vollständig sichtbare Tabs bleiben ruhig stehen.
   - Schließen oder Umsortieren inaktiver Tabs löst kein ungewolltes Zurückspringen aus.

## Offene Punkte
- Keine offenen Punkte.

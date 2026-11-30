# HANDOFF.md — Aktueller Session-Stand

> Kurzfristige Übergabe für die nächste Session. Wird nach jeder abgeschlossenen Session überschrieben bzw. bereinigt. Langfristige Architektur- & Plattform-Regeln stehen in `AGENTS.md`.

**Stand:** 2026-11-30 · Branch `main` (alle Änderungen gebaut & auf GitHub Pages deployed)

---

## Zuletzt umgesetzt (abgeschlossen)
1. **Zugeklappte Ordner in der Seitenleiste persistent gespeichert (`src/utils/storage.ts`, `src/components/Sidebar.tsx`):**
   - `STORAGE_KEYS.COLLAPSED_FOLDERS` (`solid-notes:v1:collapsedFolders`) und `STORAGE_KEYS.FAVORITES_COLLAPSED` (`solid-notes:v1:favoritesCollapsed`) inkl. Lade-/Speicher-Helfern (`loadCollapsedFolderIds`, `saveCollapsedFolderIds`, `loadFavoritesCollapsed`, `saveFavoritesCollapsed`) ergänzt.
   - `Sidebar.tsx` initialisiert `collapsedIds` und `favoritesCollapsed` beim Start aus `localStorage`, speichert Änderungen (einzelnes Ein-/Ausklappen, „Einklappen/Aufklappen“, Drag-&-Drop-Auto-Expand) reaktiv und bereinigt verwaiste IDs gelöschter Ordner automatisch.

## Offene Punkte
- Keine offenen Punkte.

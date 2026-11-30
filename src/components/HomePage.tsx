import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import type { NotesStore } from '../store/notesStore';
import {
  FOLDER_COLORS,
  type CanvasPage,
  type Folder,
  type Note,
  type ThemeMode,
} from '../types';
import {
  computePageContentBounds,
  renderFullCanvas,
  renderInfiniteCanvas,
} from '../utils/canvasRenderer';
import {
  createFilesQuickImportPayload,
  parseQuickImportFromDataTransfer,
} from '../utils/clipboardImport';
import {
  IconChevronDown,
  IconChevronRight,
  IconClipboardPaste,
  IconCopy,
  IconExitFullscreen,
  IconFileText,
  IconFileUp,
  IconFolder,
  IconFolderPlus,
  IconGrid,
  IconInfinity,
  IconList,
  IconMaximize,
  IconMoon,
  IconPen,
  IconPin,
  IconPlus,
  IconSearch,
  IconSidebar,
  IconSparkles,
  IconSun,
  IconTrash,
  IconX,
} from './Icons';

interface HomePageProps {
  store: NotesStore;
}

type SortMode = 'custom' | 'updated' | 'created' | 'title';
type HomeViewMode = 'grid' | 'list';

type FolderStructureRow =
  | {
      kind: 'folder';
      folder: Folder;
      depth: number;
      hasEntries: boolean;
      isExpanded: boolean;
      directNotes: number;
      totalNotes: number;
      subfolderCount: number;
      isRoot: boolean;
      guideColumns: boolean[];
      isLastSibling: boolean;
    }
  | {
      kind: 'note';
      note: Note;
      depth: number;
      hasCanvas: boolean;
      isInfinite: boolean;
      folderBadge?: Folder;
      guideColumns: boolean[];
      isLastSibling: boolean;
    }
  | {
      kind: 'divider';
      label: string;
    };

function compareFolders(a: Folder, b: Folder): number {
  const ao = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
  const bo = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
  if (ao !== bo) return ao - bo;
  return a.createdAt - b.createdAt;
}

function compareNotesInFolder(a: Note, b: Note): number {
  const aHas = a.sortOrder !== undefined;
  const bHas = b.sortOrder !== undefined;
  if (aHas !== bHas) return aHas ? 1 : -1;
  if (aHas && bHas && a.sortOrder !== b.sortOrder) {
    return a.sortOrder! - b.sortOrder!;
  }
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  return b.updatedAt - a.updatedAt;
}

function noteMatchesSearch(note: Note, q: string): boolean {
  if (!q) return true;
  return (
    note.title.toLowerCase().includes(q) ||
    note.content.toLowerCase().includes(q) ||
    note.tags.some((t) => t.toLowerCase().includes(q)) ||
    note.pages.some(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.texts.some((t) => t.text.toLowerCase().includes(q))
    )
  );
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 11) return 'Guten Morgen';
  if (hour < 18) return 'Guten Tag';
  return 'Guten Abend';
}

function formatDate(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Gerade eben';
  if (mins < 60) return `vor ${mins} Min.`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `vor ${hours} Std.`;
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(timestamp));
}

function getExcerpt(content: string): string {
  const cleaned = content
    .replace(/^#+\s*/gm, '')
    .replace(/[-*]\s+\[[ xX]\]\s+/g, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '[Bild]')
    .replace(/[*_`>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Keine Textnotiz — zum Öffnen klicken';
  return cleaned.length > 105 ? `${cleaned.slice(0, 105)}…` : cleaned;
}

function NotePreviewCanvas(props: {
  page: CanvasPage;
  theme: ThemeMode;
  isInfinite?: boolean;
}) {
  let canvasEl: HTMLCanvasElement | undefined;

  const draw = () => {
    const canvas = canvasEl;
    if (!canvas) return;
    const cssW = 280;
    const cssH = 148;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (props.isInfinite) {
      const bounds = computePageContentBounds(props.page, ctx);
      if (bounds) {
        const pad = 42;
        const bw = Math.max(260, bounds.maxX - bounds.minX + pad * 2);
        const bh = Math.max(140, bounds.maxY - bounds.minY + pad * 2);
        const zoom = Math.min(cssW / bw, cssH / bh);
        const cx = (bounds.minX + bounds.maxX) / 2;
        const cy = (bounds.minY + bounds.maxY) / 2;
        renderInfiniteCanvas(
          ctx,
          props.page,
          cssW,
          cssH,
          { x: cx - cssW / (2 * zoom), y: cy - cssH / (2 * zoom), zoom },
          props.theme,
          dpr,
          { onImageLoad: draw }
        );
      } else {
        renderInfiniteCanvas(
          ctx,
          props.page,
          cssW,
          cssH,
          { x: 0, y: 0, zoom: 0.55 },
          props.theme,
          dpr,
          { onImageLoad: draw }
        );
      }
      return;
    }

    // Fit full page width into preview card (showing top portion of tall pages cleanly)
    const scale = targetW / Math.max(1, props.page.width);
    renderFullCanvas(ctx, props.page, null, props.theme, scale, {
      onImageLoad: draw,
    });
  };

  createEffect(() => {
    void props.page.width;
    void props.page.height;
    void props.page.strokes;
    void props.page.texts;
    void props.page.images;
    void props.page.paperConfig;
    void props.page.backgroundImage;
    void props.theme;
    void props.isInfinite;
    requestAnimationFrame(draw);
  });

  return <canvas ref={canvasEl} class="home-note-canvas" />;
}

export function HomePage(props: HomePageProps) {
  const [viewMode, setViewMode] = createSignal<HomeViewMode>('grid');
  const [sortMode, setSortMode] = createSignal<SortMode>('updated');
  const [creatingFolder, setCreatingFolder] = createSignal(false);
  const [folderName, setFolderName] = createSignal('');
  const [folderColor, setFolderColor] = createSignal<string>(FOLDER_COLORS[0]);
  const [isHomeDragOver, setIsHomeDragOver] = createSignal(false);
  const [collapsedTreeIds, setCollapsedTreeIds] = createSignal<Set<string>>(new Set());
  const [includeSubfolderNotes, setIncludeSubfolderNotes] = createSignal(true);
  let homeImportInputRef: HTMLInputElement | undefined;

  const homeFilter = () => props.store.filterMode();
  const homeFolderId = () => props.store.selectedFolderId();

  const handleFilesForImportDialog = (files: File[]) => {
    const payload = createFilesQuickImportPayload(files);
    if (!payload) {
      props.store.showToast('Keine gültigen PDF- oder Bilddateien gefunden');
      return;
    }
    props.store.openImportDialog({
      payload,
      defaultTarget: 'new',
    });
  };

  const handleHomeDrop = async (e: DragEvent) => {
    e.preventDefault();
    setIsHomeDragOver(false);
    const payload = await parseQuickImportFromDataTransfer(e.dataTransfer);
    if (payload) {
      props.store.openImportDialog({ payload, defaultTarget: 'new' });
    }
  };

  const totalPages = createMemo(() =>
    props.store.notes().reduce((sum, n) => sum + n.pages.length, 0)
  );

  const pinnedNotes = createMemo(() =>
    props.store
      .notes()
      .filter((n) => n.pinned)
      .sort((a, b) => b.updatedAt - a.updatedAt)
  );

  const folderMap = createMemo(() => {
    const map = new Map<string, Folder>();
    for (const f of props.store.folders()) {
      map.set(f.id, f);
    }
    return map;
  });

  const childrenByParent = createMemo(() => {
    const map = folderMap();
    const groups = new Map<string | null, Folder[]>();
    for (const folder of props.store.folders()) {
      const parentKey =
        folder.parentId && folder.parentId !== folder.id && map.has(folder.parentId)
          ? folder.parentId
          : null;
      const list = groups.get(parentKey);
      if (list) {
        list.push(folder);
      } else {
        groups.set(parentKey, [folder]);
      }
    }
    for (const list of groups.values()) {
      list.sort(compareFolders);
    }
    return groups;
  });

  const sortedFolders = createMemo(() => {
    const childrenMap = childrenByParent();
    const result: Folder[] = [];
    const visited = new Set<string>();
    const visit = (parentId: string | null) => {
      const children = childrenMap.get(parentId) ?? [];
      for (const child of children) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        result.push(child);
        visit(child.id);
      }
    };
    visit(null);
    for (const folder of props.store.folders()) {
      if (!visited.has(folder.id)) {
        visited.add(folder.id);
        result.push(folder);
      }
    }
    return result;
  });

  const notesByFolder = createMemo(() => {
    const groups = new Map<string, Note[]>();
    for (const note of props.store.notes()) {
      if (!note.folderId) continue;
      const list = groups.get(note.folderId);
      if (list) {
        list.push(note);
      } else {
        groups.set(note.folderId, [note]);
      }
    }
    for (const list of groups.values()) {
      list.sort(compareNotesInFolder);
    }
    return groups;
  });

  const directNoteCounts = createMemo(() => {
    const counts = new Map<string, number>();
    for (const [fid, list] of notesByFolder()) {
      counts.set(fid, list.length);
    }
    return counts;
  });

  const folderMetrics = createMemo(() => {
    const map = folderMap();
    const childrenMap = childrenByParent();
    const notesMap = notesByFolder();
    const metrics = new Map<
      string,
      { totalNotes: number; subfolderCount: number; latestUpdatedAt: number }
    >();

    const compute = (
      id: string,
      stack: Set<string>
    ): { totalNotes: number; subfolderCount: number; latestUpdatedAt: number } => {
      const cached = metrics.get(id);
      if (cached) return cached;
      const folder = map.get(id);
      const fallbackTs = folder?.createdAt ?? 0;
      if (stack.has(id)) {
        return { totalNotes: 0, subfolderCount: 0, latestUpdatedAt: fallbackTs };
      }
      stack.add(id);

      const directNotes = notesMap.get(id) ?? [];
      let totalNotes = directNotes.length;
      let subfolderCount = 0;
      let latestUpdatedAt = fallbackTs;
      for (const note of directNotes) {
        if (note.updatedAt > latestUpdatedAt) latestUpdatedAt = note.updatedAt;
      }

      const children = childrenMap.get(id) ?? [];
      for (const child of children) {
        const childMetrics = compute(child.id, stack);
        totalNotes += childMetrics.totalNotes;
        subfolderCount += 1 + childMetrics.subfolderCount;
        if (childMetrics.latestUpdatedAt > latestUpdatedAt) {
          latestUpdatedAt = childMetrics.latestUpdatedAt;
        }
      }

      stack.delete(id);
      const entry = { totalNotes, subfolderCount, latestUpdatedAt };
      metrics.set(id, entry);
      return entry;
    };

    for (const folder of props.store.folders()) {
      compute(folder.id, new Set());
    }
    return metrics;
  });

  const noteUserOrderMap = createMemo(() => {
    const childrenMap = childrenByParent();
    const notesMap = notesByFolder();
    const order = new Map<string, number>();
    const visitedFolders = new Set<string>();
    let idx = 0;

    const visitFolder = (folderId: string) => {
      if (visitedFolders.has(folderId)) return;
      visitedFolders.add(folderId);
      const childFolders = childrenMap.get(folderId) ?? [];
      for (const child of childFolders) {
        visitFolder(child.id);
      }
      const directNotes = notesMap.get(folderId) ?? [];
      for (const note of directNotes) {
        if (!order.has(note.id)) {
          order.set(note.id, idx++);
        }
      }
    };

    for (const rootFolder of childrenMap.get(null) ?? []) {
      visitFolder(rootFolder.id);
    }

    const unfiledAndRemaining = props.store
      .notes()
      .filter((n) => !order.has(n.id))
      .sort(compareNotesInFolder);
    for (const note of unfiledAndRemaining) {
      order.set(note.id, idx++);
    }

    return order;
  });

  const selectedFolder = createMemo(() => {
    if (homeFilter() !== 'folder') return undefined;
    const fid = homeFolderId();
    return fid ? folderMap().get(fid) : undefined;
  });

  const selectedFolderTrail = createMemo(() => {
    const root = selectedFolder();
    if (!root) return [];
    const map = folderMap();
    const trail: Folder[] = [root];
    const seen = new Set<string>([root.id]);
    let curr = root;
    while (curr.parentId && !seen.has(curr.parentId)) {
      const parent = map.get(curr.parentId);
      if (!parent) break;
      seen.add(parent.id);
      trail.unshift(parent);
      curr = parent;
    }
    return trail;
  });

  const selectedSubfolderCount = createMemo(() => {
    const sel = selectedFolder();
    if (!sel) return 0;
    return folderMetrics().get(sel.id)?.subfolderCount ?? 0;
  });

  const collapsibleTreeFolderIds = createMemo(() => {
    const filter = homeFilter();
    const childrenMap = childrenByParent();
    const notesMap = notesByFolder();
    const ids: string[] = [];

    if (filter === 'folder') {
      const sel = selectedFolder();
      if (!sel) return ids;
      const visited = new Set<string>([sel.id]);
      const walk = (parentId: string, depth: number) => {
        const children = childrenMap.get(parentId) ?? [];
        for (const child of children) {
          if (visited.has(child.id)) continue;
          visited.add(child.id);
          const hasChildFolders = (childrenMap.get(child.id) ?? []).length > 0;
          const hasDirectNotes = (notesMap.get(child.id) ?? []).length > 0;
          if (depth >= 1 && (hasChildFolders || hasDirectNotes)) {
            ids.push(child.id);
          }
          walk(child.id, depth + 1);
        }
      };
      walk(sel.id, 1);
      return ids;
    }

    if (filter === 'all') {
      const visited = new Set<string>();
      const walk = (parentId: string | null) => {
        const children = childrenMap.get(parentId) ?? [];
        for (const child of children) {
          if (visited.has(child.id)) continue;
          visited.add(child.id);
          const hasChildFolders = (childrenMap.get(child.id) ?? []).length > 0;
          const hasDirectNotes = (notesMap.get(child.id) ?? []).length > 0;
          if (hasChildFolders || hasDirectNotes) {
            ids.push(child.id);
          }
          walk(child.id);
        }
      };
      walk(null);
      return ids;
    }

    return ids;
  });

  const allTreeFoldersCollapsed = createMemo(() => {
    const ids = collapsibleTreeFolderIds();
    if (ids.length === 0) return false;
    const collapsed = collapsedTreeIds();
    return ids.every((id) => collapsed.has(id));
  });

  const listTreeRows = createMemo<FolderStructureRow[]>(() => {
    const filter = homeFilter();
    const childrenMap = childrenByParent();
    const notesMap = notesByFolder();
    const direct = directNoteCounts();
    const metrics = folderMetrics();
    const collapsed = collapsedTreeIds();
    const q = props.store.searchQuery().trim().toLowerCase();
    const defaultCanvasMode = props.store.settings().canvasMode;
    const sort = sortMode();
    const fMap = folderMap();
    const rows: FolderStructureRow[] = [];

    const makeNoteRow = (
      note: Note,
      depth: number,
      guideColumns: boolean[],
      isLastSibling: boolean,
      showFolderBadge = false
    ): Extract<FolderStructureRow, { kind: 'note' }> => {
      const hasCanvas = note.pages.some(
        (p) => p.strokes.length > 0 || p.texts.length > 0 || p.images.length > 0
      );
      const isInfinite = (note.settings?.canvasMode ?? defaultCanvasMode) === 'infinite';
      return {
        kind: 'note',
        note,
        depth,
        hasCanvas,
        isInfinite,
        folderBadge:
          showFolderBadge && note.folderId ? fMap.get(note.folderId) : undefined,
        guideColumns,
        isLastSibling,
      };
    };

    if (filter === 'pinned' || filter === 'unfiled') {
      const flat = visibleNotes();
      flat.forEach((note, index) => {
        rows.push(
          makeNoteRow(
            note,
            0,
            [],
            index === flat.length - 1,
            filter === 'pinned'
          )
        );
      });
      return rows;
    }

    const getVisibleFolderNotes = (folderId: string): Note[] => {
      const list = notesMap.get(folderId) ?? [];
      if (!q) return list;
      return list.filter((n) => noteMatchesSearch(n, q));
    };

    const folderHasSearchMatch = (folder: Folder, stack: Set<string>): boolean => {
      if (!q) return true;
      if (folder.name.toLowerCase().includes(q)) return true;
      if (getVisibleFolderNotes(folder.id).length > 0) return true;
      if (stack.has(folder.id)) return false;
      stack.add(folder.id);
      const children = childrenMap.get(folder.id) ?? [];
      const matched = children.some((c) => folderHasSearchMatch(c, stack));
      stack.delete(folder.id);
      return matched;
    };

    const sortFolderList = (list: Folder[]): Folder[] => {
      if (sort === 'custom' || list.length <= 1) return list;
      return [...list].sort((a, b) => {
        if (sort === 'title') {
          return a.name.localeCompare(b.name, 'de');
        }
        if (sort === 'created') return b.createdAt - a.createdAt;
        const aUpdated = metrics.get(a.id)?.latestUpdatedAt ?? a.createdAt;
        const bUpdated = metrics.get(b.id)?.latestUpdatedAt ?? b.createdAt;
        if (bUpdated !== aUpdated) return bUpdated - aUpdated;
        return compareFolders(a, b);
      });
    };

    const sortNoteList = (list: Note[]): Note[] => {
      if (sort === 'custom' || list.length <= 1) return list;
      return [...list].sort((a, b) => {
        if (sort === 'title') {
          return (a.title.trim() || 'Unbenannte Notiz').localeCompare(
            b.title.trim() || 'Unbenannte Notiz',
            'de'
          );
        }
        if (sort === 'created') return b.createdAt - a.createdAt;
        return b.updatedAt - a.updatedAt;
      });
    };

    const getVisibleChildFolders = (parentId: string | null): Folder[] => {
      const children = childrenMap.get(parentId) ?? [];
      const filtered = q
        ? children.filter((c) =>
            folderHasSearchMatch(c, parentId ? new Set([parentId]) : new Set())
          )
        : children;
      return sortFolderList(filtered);
    };

    const getSortedVisibleNotes = (folderId: string): Note[] =>
      sortNoteList(getVisibleFolderNotes(folderId));

    const visited = new Set<string>();

    const walkChildren = (parentId: string, depth: number, ancestorGuides: boolean[]) => {
      const childFolders = getVisibleChildFolders(parentId);
      const childNotes = getSortedVisibleNotes(parentId);
      const totalItems = childFolders.length + childNotes.length;

      childFolders.forEach((child, index) => {
        if (visited.has(child.id)) return;
        visited.add(child.id);
        const isLast = index === totalItems - 1;
        const grandChildFolders = getVisibleChildFolders(child.id);
        const grandChildNotes = getVisibleFolderNotes(child.id);
        const hasEntries = grandChildFolders.length > 0 || grandChildNotes.length > 0;
        const isExpanded = Boolean(q) || !collapsed.has(child.id);
        const childMetric = metrics.get(child.id) ?? {
          totalNotes: 0,
          subfolderCount: 0,
          latestUpdatedAt: child.createdAt,
        };
        rows.push({
          kind: 'folder',
          folder: child,
          depth,
          hasEntries,
          isExpanded,
          directNotes: direct.get(child.id) ?? 0,
          totalNotes: childMetric.totalNotes,
          subfolderCount: childMetric.subfolderCount,
          isRoot: false,
          guideColumns: ancestorGuides,
          isLastSibling: isLast,
        });
        if (hasEntries && isExpanded) {
          walkChildren(child.id, depth + 1, [...ancestorGuides, !isLast]);
        }
      });

      childNotes.forEach((note, index) => {
        const itemIndex = childFolders.length + index;
        const isLast = itemIndex === totalItems - 1;
        rows.push(makeNoteRow(note, depth, ancestorGuides, isLast));
      });
    };

    if (filter === 'folder') {
      const sel = selectedFolder();
      if (!sel) return rows;
      visited.add(sel.id);
      const selChildFolders = getVisibleChildFolders(sel.id);
      const selDirectNotes = getSortedVisibleNotes(sel.id);
      const selMetric = metrics.get(sel.id) ?? {
        totalNotes: 0,
        subfolderCount: 0,
        latestUpdatedAt: sel.createdAt,
      };
      rows.push({
        kind: 'folder',
        folder: sel,
        depth: 0,
        hasEntries: selChildFolders.length > 0 || selDirectNotes.length > 0,
        isExpanded: true,
        directNotes: direct.get(sel.id) ?? 0,
        totalNotes: selMetric.totalNotes,
        subfolderCount: selMetric.subfolderCount,
        isRoot: true,
        guideColumns: [],
        isLastSibling: true,
      });
      walkChildren(sel.id, 1, []);
      return rows;
    }

    // filter === 'all': render all root folders + subfolders + notes, then unfiled notes
    const rootFolders = getVisibleChildFolders(null);
    rootFolders.forEach((folder, index) => {
      if (visited.has(folder.id)) return;
      visited.add(folder.id);
      const childFolders = getVisibleChildFolders(folder.id);
      const childNotes = getVisibleFolderNotes(folder.id);
      const hasEntries = childFolders.length > 0 || childNotes.length > 0;
      const isExpanded = Boolean(q) || !collapsed.has(folder.id);
      const metric = metrics.get(folder.id) ?? {
        totalNotes: 0,
        subfolderCount: 0,
        latestUpdatedAt: folder.createdAt,
      };
      rows.push({
        kind: 'folder',
        folder,
        depth: 0,
        hasEntries,
        isExpanded,
        directNotes: direct.get(folder.id) ?? 0,
        totalNotes: metric.totalNotes,
        subfolderCount: metric.subfolderCount,
        isRoot: false,
        guideColumns: [],
        isLastSibling: index === rootFolders.length - 1,
      });
      if (hasEntries && isExpanded) {
        walkChildren(folder.id, 1, []);
      }
    });

    const unfiledNotes = sortNoteList(
      props.store
        .notes()
        .filter((n) => (!n.folderId || !fMap.has(n.folderId)) && noteMatchesSearch(n, q))
        .sort(compareNotesInFolder)
    );
    if (unfiledNotes.length > 0) {
      if (rootFolders.length > 0) {
        rows.push({ kind: 'divider', label: 'Ohne Ordner' });
      }
      unfiledNotes.forEach((note, index) => {
        rows.push(makeNoteRow(note, 0, [], index === unfiledNotes.length - 1));
      });
    }

    return rows;
  });

  const toggleTreeFolderCollapse = (folderId: string) => {
    setCollapsedTreeIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  const toggleAllTreeFoldersCollapse = () => {
    const ids = collapsibleTreeFolderIds();
    if (ids.length === 0) return;
    if (allTreeFoldersCollapsed()) {
      setCollapsedTreeIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
    } else {
      setCollapsedTreeIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.add(id);
        return next;
      });
    }
  };

  const getFolderPath = (folder: Folder): string => {
    const map = folderMap();
    const parts: string[] = [];
    let curr: Folder | undefined = folder;
    let guard = 0;
    while (curr?.parentId && guard < 10) {
      const parent = map.get(curr.parentId);
      if (!parent) break;
      parts.unshift(parent.name);
      curr = parent;
      guard++;
    }
    return parts.join(' / ');
  };

  const getSubtreeIds = (rootId: string): Set<string> => {
    const set = new Set<string>([rootId]);
    const list = props.store.folders();
    let changed = true;
    while (changed) {
      changed = false;
      for (const f of list) {
        if (f.parentId && set.has(f.parentId) && !set.has(f.id)) {
          set.add(f.id);
          changed = true;
        }
      }
    }
    return set;
  };

  const visibleNotes = createMemo(() => {
    const q = props.store.searchQuery().trim().toLowerCase();
    const filter = homeFilter();
    const fid = homeFolderId();
    const allowedFolders =
      filter === 'folder' && fid
        ? includeSubfolderNotes()
          ? getSubtreeIds(fid)
          : new Set([fid])
        : null;

    const list = props.store.notes().filter((note) => {
      if (filter === 'pinned' && !note.pinned) return false;
      if (filter === 'unfiled' && note.folderId !== null) return false;
      if (allowedFolders && (!note.folderId || !allowedFolders.has(note.folderId))) {
        return false;
      }
      if (!q) return true;
      return (
        note.title.toLowerCase().includes(q) ||
        note.content.toLowerCase().includes(q) ||
        note.tags.some((t) => t.toLowerCase().includes(q)) ||
        note.pages.some(
          (p) =>
            p.title.toLowerCase().includes(q) ||
            p.texts.some((t) => t.text.toLowerCase().includes(q))
        )
      );
    });

    const sort = sortMode();
    if (sort === 'custom') {
      const userOrder = noteUserOrderMap();
      return [...list].sort((a, b) => {
        const oa = userOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const ob = userOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        if (oa !== ob) return oa - ob;
        return compareNotesInFolder(a, b);
      });
    }
    return [...list].sort((a, b) => {
      if (sort === 'title') {
        return (a.title.trim() || 'Unbenannte Notiz').localeCompare(
          b.title.trim() || 'Unbenannte Notiz',
          'de'
        );
      }
      if (sort === 'created') return b.createdAt - a.createdAt;
      return b.updatedAt - a.updatedAt;
    });
  });

  const handleCreateFolder = () => {
    const name = folderName().trim();
    if (!name) return;
    const created = props.store.createFolder(name, folderColor(), null);
    setFolderName('');
    setCreatingFolder(false);
    if (created) {
      props.store.selectFolder(created.id);
    }
  };

  const renderNoteCard = (note: Note) => {
    const firstPage = () => note.pages[0];
    const folder = () => (note.folderId ? folderMap().get(note.folderId) : undefined);
    const isInf = () =>
      (note.settings?.canvasMode ?? props.store.settings().canvasMode) === 'infinite';

    return (
      <article
        class="home-note-card"
        onClick={() => props.store.openNote(note.id)}
      >
        <div class="home-note-preview">
          <Show when={firstPage()}>
            {(p) => (
              <NotePreviewCanvas
                page={p()}
                theme={props.store.theme()}
                isInfinite={isInf()}
              />
            )}
          </Show>
          <div class="home-note-preview-badges">
            <Show when={isInf()}>
              <span class="hnp-badge is-infinite" title="Unendlicher Canvas (OneNote-Modus)">
                <IconInfinity size={12} />
                <span>Unendlich</span>
              </span>
            </Show>
            <Show when={!isInf() && note.pages.length > 1}>
              <span class="hnp-badge">{note.pages.length} Seiten</span>
            </Show>
            <Show when={note.pinned}>
              <span class="hnp-badge is-pin" title="Angepinnt">
                <IconPin size={11} filled />
              </span>
            </Show>
          </div>
          <div class="home-note-hover-actions" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              class="hnh-btn"
              classList={{ 'is-pinned': note.pinned }}
              onClick={() => props.store.togglePin(note.id)}
              title={note.pinned ? 'Lösen' : 'Anpinnen'}
            >
              <IconPin size={13} filled={note.pinned} />
            </button>
            <button
              type="button"
              class="hnh-btn"
              onClick={() => props.store.duplicateNote(note.id)}
              title="Duplizieren"
            >
              <IconCopy size={13} />
            </button>
            <button
              type="button"
              class="hnh-btn is-danger"
              onClick={() => props.store.deleteNote(note.id)}
              title="Löschen"
            >
              <IconTrash size={13} />
            </button>
          </div>
        </div>

        <div class="home-note-body">
          <h3 class="home-note-title">
            {note.title.trim() || 'Unbenannte Notiz'}
          </h3>
          <p class="home-note-excerpt">{getExcerpt(note.content)}</p>

          <div class="home-note-meta">
            <span class="home-note-date">{formatDate(note.updatedAt)}</span>
            <Show when={folder()}>
              {(f) => (
                <span class="note-folder-pill">
                  <span class="nfp-dot" style={{ background: f().color }} />
                  <span>{f().name}</span>
                </span>
              )}
            </Show>
          </div>

          <Show when={note.tags.length > 0}>
            <div class="home-note-tags">
              <For each={note.tags.slice(0, 3)}>
                {(tag) => <span class="mini-tag">#{tag}</span>}
              </For>
            </div>
          </Show>
        </div>
      </article>
    );
  };

  return (
    <div
      class="home-page"
      classList={{ 'is-drag-over': isHomeDragOver() }}
      onDragOver={(e) => {
        e.preventDefault();
        setIsHomeDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsHomeDragOver(false);
      }}
      onDrop={(e) => void handleHomeDrop(e)}
    >
      {/* Top Bar */}
      <header class="home-topbar">
        <div class="home-topbar-left">
          <button
            type="button"
            class="icon-btn"
            onClick={() => props.store.setSidebarOpen((v) => !v)}
            title="Seitenleiste umschalten"
            aria-label="Seitenleiste umschalten"
          >
            <IconSidebar size={18} />
          </button>

          <div class="home-search">
            <IconSearch size={15} class="search-icon" />
            <input
              type="text"
              value={props.store.searchQuery()}
              onInput={(e) => props.store.setSearchQuery(e.currentTarget.value)}
              placeholder="Alle Notizen, Canvas-Texte & Tags durchsuchen…"
              aria-label="Alle Notizen durchsuchen"
            />
            <Show when={props.store.searchQuery().length > 0}>
              <button
                type="button"
                class="search-clear"
                onClick={() => props.store.setSearchQuery('')}
                title="Suche leeren"
              >
                <IconX size={14} />
              </button>
            </Show>
          </div>
        </div>

        <div class="home-topbar-right">
          <button
            type="button"
            class="tool-pill is-accent-pill"
            onClick={() => void props.store.quickImportFromClipboard('new')}
            title="Aus Zwischenablage importieren (Safari: Teilen → Kopieren) · Strg+Umschalt+V"
          >
            <IconClipboardPaste size={14} />
            <span class="hide-compact">Einfügen</span>
          </button>
          <button
            type="button"
            class="tool-pill"
            onClick={() => homeImportInputRef?.click()}
            title="PDF oder Bilder importieren (mit Notiz- & Ordnerwahl)"
          >
            <IconFileUp size={14} />
            <span class="hide-compact">PDF / Bild</span>
          </button>
          <input
            ref={homeImportInputRef}
            type="file"
            accept="application/pdf,.pdf,image/*"
            multiple
            class="sr-only"
            onChange={(e) => {
              const files = Array.from(e.currentTarget.files ?? []);
              if (files.length > 0) handleFilesForImportDialog(files);
              e.currentTarget.value = '';
            }}
          />
          <button
            type="button"
            class="tool-pill"
            onClick={() => setCreatingFolder((v) => !v)}
          >
            <IconFolderPlus size={14} />
            <span class="hide-compact">Neuer Ordner</span>
          </button>
          <button
            type="button"
            class="btn-primary"
            onClick={() =>
              props.store.createNote(
                homeFilter() === 'folder' ? homeFolderId() : undefined
              )
            }
          >
            <IconPlus size={16} />
            <span>Neue Notiz</span>
          </button>
          <button
            type="button"
            class="icon-btn"
            classList={{ 'is-fullscreen-active': props.store.isFullscreen() }}
            onClick={() => props.store.toggleFullscreen()}
            title={
              props.store.isFullscreen()
                ? 'Vollbildmodus beenden (F11)'
                : 'Vollbildmodus aktivieren (F11)'
            }
            aria-label={
              props.store.isFullscreen()
                ? 'Vollbildmodus beenden'
                : 'Vollbildmodus aktivieren'
            }
          >
            <Show
              when={props.store.isFullscreen()}
              fallback={<IconMaximize size={16} />}
            >
              <IconExitFullscreen size={16} />
            </Show>
          </button>
          <button
            type="button"
            class="icon-btn"
            onClick={() => props.store.toggleTheme()}
            title={props.store.theme() === 'light' ? 'Dunkelmodus' : 'Hellmodus'}
            aria-label="Farbschema wechseln"
          >
            <Show when={props.store.theme() === 'light'} fallback={<IconSun size={17} />}>
              <IconMoon size={17} />
            </Show>
          </button>
        </div>
      </header>

      <div class="home-scroll">
        <div class="home-container">
          {/* Hero Greeting + Stats */}
          <section class="home-hero">
            <div>
              <h1 class="home-greeting">{getGreeting()}</h1>
              <p class="home-subtitle">
                Deine Übersicht für Notizen, Skizzen, Seiten und Ordner.
              </p>
            </div>
            <div class="home-stats">
              <div class="stat-card">
                <span class="stat-value">{props.store.notes().length}</span>
                <span class="stat-label">Notizen</span>
              </div>
              <div class="stat-card">
                <span class="stat-value">{totalPages()}</span>
                <span class="stat-label">Seiten</span>
              </div>
              <div class="stat-card">
                <span class="stat-value">{props.store.folders().length}</span>
                <span class="stat-label">Ordner</span>
              </div>
              <button
                type="button"
                class="stat-card is-flashcard-stat"
                onClick={() => props.store.openFlashcards({ type: 'all' }, false)}
                title="Karteikarten öffnen und lernen"
              >
                <span class="stat-value">
                  {props.store.flashcardDeckStats().due > 0
                    ? props.store.flashcardDeckStats().due
                    : props.store.flashcardDeckStats().total}
                </span>
                <span class="stat-label">
                  {props.store.flashcardDeckStats().due > 0 ? 'Karten fällig' : 'Karteikarten'}
                </span>
              </button>
            </div>
          </section>

          {/* Inline New Folder Box if triggered */}
          <Show when={creatingFolder()}>
            <section class="home-new-folder-bar">
              <span class="hnf-label">Neuer Ordner:</span>
              <input
                ref={(el) => requestAnimationFrame(() => el.focus())}
                type="text"
                class="hnf-input"
                value={folderName()}
                onInput={(e) => setFolderName(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateFolder();
                  } else if (e.key === 'Escape') {
                    setCreatingFolder(false);
                  }
                }}
                placeholder="z. B. Uni, Projekte, Ideen…"
              />
              <div class="folder-create-colors">
                <For each={FOLDER_COLORS}>
                  {(c) => (
                    <button
                      type="button"
                      class="folder-color-dot"
                      classList={{ 'is-active': folderColor() === c }}
                      style={{ background: c }}
                      onClick={() => setFolderColor(c)}
                    />
                  )}
                </For>
              </div>
              <button
                type="button"
                class="btn-primary folder-create-submit"
                disabled={!folderName().trim()}
                onClick={handleCreateFolder}
              >
                Erstellen
              </button>
              <button
                type="button"
                class="icon-btn-xs"
                onClick={() => setCreatingFolder(false)}
              >
                <IconX size={14} />
              </button>
            </section>
          </Show>

          {/* Quick Start Templates */}
          <section class="home-section">
            <div class="home-section-head">
              <h2>
                <IconSparkles size={15} />
                <span>Schnellstart &amp; Vorlagen</span>
              </h2>
            </div>

            <div class="template-grid">
              <button
                type="button"
                class="template-card"
                onClick={() =>
                  props.store.createNoteFromTemplate({
                    title: '',
                    width: 794,
                    height: 1123,
                    pageTitle: 'A4 Seite',
                    folderId: homeFilter() === 'folder' ? homeFolderId() : null,
                  })
                }
              >
                <span class="tpl-preview tpl-cream" />
                <span class="tpl-title">Leere Notiz</span>
                <span class="tpl-sub">A4 Hoch · Canvas</span>
              </button>

              <button
                type="button"
                class="template-card"
                onClick={() =>
                  props.store.createNoteFromTemplate({
                    title: 'Unendliches Board',
                    pageTitle: 'Endlos-Fläche',
                    paperConfig: {
                      pattern: 'dots',
                      backgroundColor: '#fcf9f2',
                      lineColor: '#9c8c74',
                      spacing: 32,
                      lineOpacity: 0.24,
                      showMargin: false,
                    },
                    viewMode: 'canvas',
                    settings: { canvasMode: 'infinite' },
                    folderId: homeFilter() === 'folder' ? homeFolderId() : null,
                  })
                }
              >
                <span class="tpl-preview tpl-infinite">
                  <IconInfinity size={22} />
                </span>
                <span class="tpl-title">Unendliches Board</span>
                <span class="tpl-sub">Wie OneNote · Grenzenlos</span>
              </button>

              <button
                type="button"
                class="template-card"
                onClick={() =>
                  props.store.createNoteFromTemplate({
                    title: 'Whiteboard-Skizze',
                    width: 1280,
                    height: 720,
                    pageTitle: '16:9 Whiteboard',
                    paperConfig: {
                      pattern: 'dots',
                      backgroundColor: '#ffffff',
                      lineColor: '#64748b',
                      spacing: 32,
                      lineOpacity: 0.22,
                    },
                    viewMode: 'canvas',
                    folderId: homeFilter() === 'folder' ? homeFolderId() : null,
                  })
                }
              >
                <span class="tpl-preview tpl-whiteboard" />
                <span class="tpl-title">16:9 Whiteboard</span>
                <span class="tpl-sub">1280 × 720 · Punktraster</span>
              </button>

              <button
                type="button"
                class="template-card"
                onClick={() =>
                  props.store.createNoteFromTemplate({
                    title: 'Meeting-Notizen',
                    content: `# Meeting-Notizen\n\n**Datum:** ${new Intl.DateTimeFormat('de-DE').format(new Date())}\n\n## Agenda\n- \n\n## Aufgaben\n- [ ] Erster Schritt\n- [ ] Nächster Schritt\n`,
                    tags: ['Meeting'],
                    width: 794,
                    height: 1123,
                    pageTitle: 'Notizblock',
                    paperConfig: {
                      pattern: 'lined',
                      backgroundColor: '#fef9db',
                      lineColor: '#3b82f6',
                      spacing: 36,
                      lineOpacity: 0.28,
                      showMargin: true,
                    },
                    viewMode: 'split',
                    folderId: homeFilter() === 'folder' ? homeFolderId() : null,
                  })
                }
              >
                <span class="tpl-preview tpl-legal" />
                <span class="tpl-title">Meeting &amp; Checkliste</span>
                <span class="tpl-sub">Gelber Block · Liniert</span>
              </button>

              <button
                type="button"
                class="template-card"
                onClick={() =>
                  props.store.createNoteFromTemplate({
                    title: 'Blaupause',
                    width: 1280,
                    height: 800,
                    pageTitle: 'Blaupause',
                    paperConfig: {
                      pattern: 'grid',
                      backgroundColor: '#163a6b',
                      lineColor: '#93c5fd',
                      spacing: 32,
                      lineOpacity: 0.28,
                      showMargin: false,
                    },
                    viewMode: 'canvas',
                    folderId: homeFilter() === 'folder' ? homeFolderId() : null,
                  })
                }
              >
                <span class="tpl-preview tpl-blueprint" />
                <span class="tpl-title">Blaupause-Skizze</span>
                <span class="tpl-sub">1280 × 800 · Raster</span>
              </button>
              <button
                type="button"
                class="template-card"
                onClick={() => void props.store.quickImportFromClipboard('new')}
              >
                <span class="tpl-preview tpl-clipboard-import">
                  <IconClipboardPaste size={22} />
                </span>
                <span class="tpl-title">Aus Zwischenablage</span>
                <span class="tpl-sub">Teilen → Kopieren &amp; einfügen</span>
              </button>
              <button
                type="button"
                class="template-card"
                onClick={() => homeImportInputRef?.click()}
              >
                <span class="tpl-preview tpl-pdf-import">
                  <IconFileUp size={22} />
                </span>
                <span class="tpl-title">PDF / Bilder importieren</span>
                <span class="tpl-sub">Mit Notiz- &amp; Ordnerwahl</span>
              </button>
            </div>
          </section>

          {/* Folders Section */}
          <Show when={props.store.folders().length > 0}>
            <section class="home-section">
              <div class="home-section-head">
                <h2>
                  <IconFolder size={15} />
                  <span>Ordner</span>
                </h2>
                <Show when={homeFilter() === 'folder'}>
                  <button
                    type="button"
                    class="link-btn"
                    onClick={() => props.store.selectFilterMode('all')}
                  >
                    Ordnerfilter aufheben
                  </button>
                </Show>
              </div>

              <div class="home-folders-grid">
                <For each={sortedFolders()}>
                  {(folder) => {
                    const isSelected = () =>
                      homeFilter() === 'folder' && homeFolderId() === folder.id;
                    const parentPath = () => getFolderPath(folder);
                    const count = () =>
                      folderMetrics().get(folder.id)?.totalNotes ??
                      props.store.getFolderNoteCount(folder.id);

                    return (
                      <button
                        type="button"
                        class="home-folder-card"
                        classList={{ 'is-active': isSelected() }}
                        style={{ '--folder-color': folder.color }}
                        onClick={() => {
                          if (isSelected()) {
                            props.store.selectFilterMode('all');
                          } else {
                            props.store.selectFolder(folder.id);
                          }
                        }}
                      >
                        <span class="hfc-icon">
                          <IconFolder size={18} />
                        </span>
                        <div class="hfc-info">
                          <span class="hfc-name">{folder.name}</span>
                          <span class="hfc-meta">
                            {parentPath() ? `${parentPath()} · ` : ''}
                            {count()} {count() === 1 ? 'Notiz' : 'Notizen'}
                          </span>
                        </div>
                      </button>
                    );
                  }}
                </For>

                <button
                  type="button"
                  class="home-folder-card is-add"
                  onClick={() => setCreatingFolder(true)}
                >
                  <span class="hfc-icon">
                    <IconFolderPlus size={18} />
                  </span>
                  <div class="hfc-info">
                    <span class="hfc-name">Neuer Ordner</span>
                    <span class="hfc-meta">Notizen sortieren</span>
                  </div>
                </button>
              </div>
            </section>
          </Show>

          {/* Pinned Notes Highlight Row (only when showing unfiltered overview) */}
          <Show
            when={
              pinnedNotes().length > 0 &&
              homeFilter() === 'all' &&
              !props.store.searchQuery().trim()
            }
          >
            <section class="home-section">
              <div class="home-section-head">
                <h2>
                  <IconPin size={15} filled />
                  <span>Angepinnt</span>
                </h2>
              </div>
              <div class="home-notes-grid">
                <For each={pinnedNotes()}>{(note) => renderNoteCard(note)}</For>
              </div>
            </section>
          </Show>

          {/* Unified Notes Launcher (Grid Tab & Ordnerliste Tab with shared Sort) */}
          <section class="home-section">
            <div class="home-section-head is-wrap">
              <div class="home-filter-bar">
                <button
                  type="button"
                  class="home-filter-chip"
                  classList={{ 'is-active': homeFilter() === 'all' }}
                  onClick={() => props.store.selectFilterMode('all')}
                >
                  Alle Notizen ({props.store.notes().length})
                </button>
                <button
                  type="button"
                  class="home-filter-chip"
                  classList={{ 'is-active': homeFilter() === 'pinned' }}
                  onClick={() => props.store.selectFilterMode('pinned')}
                >
                  Angepinnt ({pinnedNotes().length})
                </button>
                <Show when={props.store.folders().length > 0}>
                  <button
                    type="button"
                    class="home-filter-chip"
                    classList={{ 'is-active': homeFilter() === 'unfiled' }}
                    onClick={() => props.store.selectFilterMode('unfiled')}
                  >
                    Ohne Ordner (
                    {props.store.notes().filter((n) => n.folderId === null).length})
                  </button>
                </Show>
                <Show when={homeFilter() === 'folder' && homeFolderId()}>
                  {(fid) => (
                    <span class="home-filter-chip is-active">
                      Ordner: {folderMap().get(fid())?.name}
                    </span>
                  )}
                </Show>
                <Show
                  when={
                    viewMode() === 'grid' &&
                    homeFilter() === 'folder' &&
                    selectedSubfolderCount() > 0
                  }
                >
                  <button
                    type="button"
                    class="home-filter-chip is-scope-toggle"
                    classList={{ 'is-active-soft': includeSubfolderNotes() }}
                    onClick={() => setIncludeSubfolderNotes((v) => !v)}
                    title={
                      includeSubfolderNotes()
                        ? 'Zeigt Notizen aus diesem Ordner und allen Unterordnern — klicken für nur direkte Notizen'
                        : 'Zeigt nur direkte Notizen dieses Ordners — klicken um Unterordner einzuschließen'
                    }
                  >
                    {includeSubfolderNotes() ? 'Inkl. Unterordner' : 'Nur dieser Ordner'}
                  </button>
                </Show>
              </div>

              <div class="home-launcher-controls">
                <div
                  class="home-view-tabs"
                  role="tablist"
                  aria-label="Ansicht wechseln"
                >
                  <button
                    type="button"
                    role="tab"
                    class="home-view-tab"
                    classList={{ 'is-active': viewMode() === 'grid' }}
                    aria-selected={viewMode() === 'grid'}
                    onClick={() => setViewMode('grid')}
                  >
                    <IconGrid size={14} />
                    <span>Grid</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    class="home-view-tab"
                    classList={{ 'is-active': viewMode() === 'list' }}
                    aria-selected={viewMode() === 'list'}
                    onClick={() => setViewMode('list')}
                  >
                    <IconList size={14} />
                    <span>Ordnerliste</span>
                  </button>
                </div>

                <label class="home-sort-select">
                  <span>Sortieren:</span>
                  <select
                    value={sortMode()}
                    onChange={(e) => setSortMode(e.currentTarget.value as SortMode)}
                  >
                    <option value="updated">Zuletzt bearbeitet</option>
                    <option value="custom">Nutzersortierung</option>
                    <option value="created">Erstellungsdatum</option>
                    <option value="title">Titel (A–Z)</option>
                  </select>
                </label>
              </div>
            </div>

            <Show
              when={viewMode() === 'grid'}
              fallback={
                <div
                  class="home-folder-structure-card"
                  style={{
                    '--folder-color': selectedFolder()?.color ?? 'var(--accent)',
                  }}
                >
                  <Show
                    when={
                      selectedFolder() ||
                      (homeFilter() === 'all' && collapsibleTreeFolderIds().length > 0)
                    }
                  >
                    <div class="hfs-topbar">
                      <Show
                        when={selectedFolder()}
                        fallback={
                          <span class="hfs-topbar-label">
                            Alle Ordner &amp; Notizen
                          </span>
                        }
                      >
                        <nav class="hfs-breadcrumb" aria-label="Ordnerpfad">
                          <button
                            type="button"
                            class="hfs-crumb"
                            onClick={() => props.store.selectFilterMode('all')}
                          >
                            Alle Ordner
                          </button>
                          <For each={selectedFolderTrail()}>
                            {(crumb, idx) => {
                              const isCurrent = () =>
                                idx() === selectedFolderTrail().length - 1;
                              return (
                                <>
                                  <span class="hfs-crumb-sep" aria-hidden="true">
                                    <IconChevronRight size={12} />
                                  </span>
                                  <Show
                                    when={!isCurrent()}
                                    fallback={
                                      <span class="hfs-crumb is-current">
                                        <span
                                          class="hfs-crumb-dot"
                                          style={{ background: crumb.color }}
                                        />
                                        <span>{crumb.name}</span>
                                      </span>
                                    }
                                  >
                                    <button
                                      type="button"
                                      class="hfs-crumb"
                                      onClick={() => props.store.selectFolder(crumb.id)}
                                    >
                                      <span
                                        class="hfs-crumb-dot"
                                        style={{ background: crumb.color }}
                                      />
                                      <span>{crumb.name}</span>
                                    </button>
                                  </Show>
                                </>
                              );
                            }}
                          </For>
                        </nav>
                      </Show>

                      <Show when={collapsibleTreeFolderIds().length > 0}>
                        <button
                          type="button"
                          class="link-btn hfs-collapse-btn"
                          onClick={toggleAllTreeFoldersCollapse}
                        >
                          {allTreeFoldersCollapsed()
                            ? 'Alle aufklappen'
                            : 'Alle einklappen'}
                        </button>
                      </Show>
                    </div>
                  </Show>

                  <Show
                    when={listTreeRows().length > 0}
                    fallback={
                      <div class="hfs-empty-subfolders">
                        <span>Keine Notizen oder Ordner gefunden.</span>
                        <div class="hfs-empty-actions">
                          <button
                            type="button"
                            class="link-btn"
                            onClick={() =>
                              props.store.createNote(
                                homeFilter() === 'folder' ? homeFolderId() : undefined
                              )
                            }
                          >
                            + Neue Notiz
                          </button>
                          <Show
                            when={props.store.searchQuery() || homeFilter() !== 'all'}
                          >
                            <button
                              type="button"
                              class="link-btn"
                              onClick={() => {
                                props.store.setSearchQuery('');
                                props.store.selectFilterMode('all');
                              }}
                            >
                              Filter zurücksetzen
                            </button>
                          </Show>
                        </div>
                      </div>
                    }
                  >
                    <div
                      class="hfs-tree"
                      role="tree"
                      aria-label="Ordnerstruktur mit Unterordnern und Notizen"
                    >
                      <For each={listTreeRows()}>
                        {(row) => {
                          if (row.kind === 'divider') {
                            return (
                              <div class="hfs-divider" role="separator">
                                <span>{row.label}</span>
                              </div>
                            );
                          }

                          if (row.kind === 'note') {
                            const noteTitle = () =>
                              row.note.title.trim() || 'Unbenannte Notiz';
                            return (
                              <div
                                class="hfs-row is-note is-clickable"
                                role="treeitem"
                                aria-level={row.depth + 1}
                                onClick={() => props.store.openNote(row.note.id)}
                                title={noteTitle()}
                              >
                                <div class="hfs-left">
                                  <Show when={row.depth > 0}>
                                    <div class="hfs-guides" aria-hidden="true">
                                      <For each={row.guideColumns}>
                                        {(hasLine) => (
                                          <span
                                            class="hfs-guide-col"
                                            classList={{ 'has-line': hasLine }}
                                          />
                                        )}
                                      </For>
                                      <span
                                        class="hfs-guide-col is-branch"
                                        classList={{ 'is-last': row.isLastSibling }}
                                      />
                                    </div>
                                    <span class="hfs-toggle-spacer" aria-hidden="true" />
                                  </Show>

                                  <span
                                    class="hfs-note-icon"
                                    classList={{ 'is-infinite': row.isInfinite }}
                                    aria-hidden="true"
                                  >
                                    <Show
                                      when={row.isInfinite}
                                      fallback={
                                        <Show
                                          when={row.hasCanvas}
                                          fallback={<IconFileText size={14} />}
                                        >
                                          <IconPen size={13} />
                                        </Show>
                                      }
                                    >
                                      <IconInfinity size={14} />
                                    </Show>
                                  </span>

                                  <span class="hfs-note-title">{noteTitle()}</span>
                                </div>

                                <div class="hfs-right">
                                  <div class="hfs-meta">
                                    <Show when={row.folderBadge}>
                                      {(f) => (
                                        <span class="note-folder-pill">
                                          <span
                                            class="nfp-dot"
                                            style={{ background: f().color }}
                                          />
                                          <span>{f().name}</span>
                                        </span>
                                      )}
                                    </Show>
                                    <Show when={row.note.pinned}>
                                      <span class="hfs-note-pin" title="Angepinnt">
                                        <IconPin size={11} filled />
                                      </span>
                                    </Show>
                                    <Show when={row.isInfinite}>
                                      <span class="hfs-note-badge is-infinite">
                                        Unendlich
                                      </span>
                                    </Show>
                                    <Show
                                      when={!row.isInfinite && row.note.pages.length > 1}
                                    >
                                      <span
                                        class="hfs-note-badge"
                                        title={`${row.note.pages.length} Seiten`}
                                      >
                                        {row.note.pages.length} S.
                                      </span>
                                    </Show>
                                    <span class="hfs-note-date">
                                      {formatDate(row.note.updatedAt)}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          }

                          const noteSummary = () => {
                            if (
                              row.subfolderCount > 0 &&
                              row.directNotes !== row.totalNotes
                            ) {
                              return `${row.directNotes} direkt · ${row.totalNotes} gesamt`;
                            }
                            return `${row.totalNotes} ${row.totalNotes === 1 ? 'Notiz' : 'Notizen'}`;
                          };

                          return (
                            <div
                              class="hfs-row"
                              classList={{
                                'is-root': row.isRoot,
                                'is-clickable': !row.isRoot,
                              }}
                              style={{ '--folder-color': row.folder.color }}
                              role="treeitem"
                              aria-level={row.depth + 1}
                              aria-selected={row.isRoot}
                              aria-expanded={row.hasEntries ? row.isExpanded : undefined}
                              onClick={() => {
                                if (!row.isRoot) {
                                  props.store.selectFolder(row.folder.id);
                                }
                              }}
                            >
                              <div class="hfs-left">
                                <Show when={row.depth > 0}>
                                  <div class="hfs-guides" aria-hidden="true">
                                    <For each={row.guideColumns}>
                                      {(hasLine) => (
                                        <span
                                          class="hfs-guide-col"
                                          classList={{ 'has-line': hasLine }}
                                        />
                                      )}
                                    </For>
                                    <span
                                      class="hfs-guide-col is-branch"
                                      classList={{ 'is-last': row.isLastSibling }}
                                    />
                                  </div>
                                </Show>

                                <Show
                                  when={!row.isRoot && row.hasEntries}
                                  fallback={
                                    <Show when={!row.isRoot}>
                                      <span class="hfs-toggle-spacer" aria-hidden="true" />
                                    </Show>
                                  }
                                >
                                  <button
                                    type="button"
                                    class="hfs-toggle"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleTreeFolderCollapse(row.folder.id);
                                    }}
                                    title={
                                      row.isExpanded
                                        ? 'Ordner einklappen'
                                        : 'Ordner aufklappen'
                                    }
                                    aria-label={
                                      row.isExpanded
                                        ? `${row.folder.name} einklappen`
                                        : `${row.folder.name} aufklappen`
                                    }
                                  >
                                    <Show
                                      when={row.isExpanded}
                                      fallback={<IconChevronRight size={13} />}
                                    >
                                      <IconChevronDown size={13} />
                                    </Show>
                                  </button>
                                </Show>

                                <span class="hfs-icon">
                                  <IconFolder size={row.isRoot ? 16 : 15} />
                                </span>

                                <span class="hfs-name" title={row.folder.name}>
                                  {row.folder.name}
                                </span>

                                <Show when={row.isRoot}>
                                  <span class="hfs-root-badge">Ausgewählt</span>
                                </Show>
                              </div>

                              <div class="hfs-right">
                                <div class="hfs-meta">
                                  <Show when={row.subfolderCount > 0}>
                                    <span class="hfs-meta-pill">
                                      {row.subfolderCount} Unterordner
                                    </span>
                                  </Show>
                                  <span
                                    class="hfs-note-count"
                                    title={`${row.directNotes} direkte Notizen, ${row.totalNotes} insgesamt`}
                                  >
                                    {noteSummary()}
                                  </span>
                                </div>

                                <div
                                  class="hfs-actions"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    class="hfs-action-btn"
                                    onClick={() => props.store.createNote(row.folder.id)}
                                    title={`Neue Notiz in „${row.folder.name}“ erstellen`}
                                    aria-label={`Neue Notiz in ${row.folder.name} erstellen`}
                                  >
                                    <IconPlus size={13} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        }}
                      </For>
                    </div>

                    <Show
                      when={
                        homeFilter() === 'folder' &&
                        selectedFolder() &&
                        listTreeRows().length <= 1
                      }
                    >
                      <div class="hfs-empty-subfolders">
                        <span>
                          {props.store.searchQuery().trim()
                            ? `Keine passenden Unterordner oder Notizen in „${selectedFolder()!.name}“.`
                            : `„${selectedFolder()!.name}“ enthält noch keine Unterordner oder Notizen.`}
                        </span>
                        <div class="hfs-empty-actions">
                          <button
                            type="button"
                            class="link-btn"
                            onClick={() =>
                              props.store.createNote(selectedFolder()!.id)
                            }
                          >
                            + Neue Notiz
                          </button>
                        </div>
                      </div>
                    </Show>
                  </Show>
                </div>
              }
            >
              <Show
                when={visibleNotes().length > 0}
                fallback={
                  <div class="home-empty">
                    <div class="empty-icon">
                      <IconPen size={26} />
                    </div>
                    <h3>Keine Notizen gefunden</h3>
                    <p>
                      Erstelle eine neue Notiz oder passe deine Suche bzw. Ordnerauswahl an.
                    </p>
                    <div class="home-empty-actions">
                      <button
                        type="button"
                        class="btn-primary"
                        onClick={() =>
                          props.store.createNote(
                            homeFilter() === 'folder' ? homeFolderId() : undefined
                          )
                        }
                      >
                        <IconPlus size={15} />
                        <span>Neue Notiz erstellen</span>
                      </button>
                      <Show
                        when={props.store.searchQuery() || homeFilter() !== 'all'}
                      >
                        <button
                          type="button"
                          class="tool-pill"
                          onClick={() => {
                            props.store.setSearchQuery('');
                            props.store.selectFilterMode('all');
                          }}
                        >
                          Filter zurücksetzen
                        </button>
                      </Show>
                    </div>
                  </div>
                }
              >
                <div class="home-notes-grid">
                  <For each={visibleNotes()}>{(note) => renderNoteCard(note)}</For>
                </div>
              </Show>
            </Show>
          </section>
        </div>
      </div>
    </div>
  );
}

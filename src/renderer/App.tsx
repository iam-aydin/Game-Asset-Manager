import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { installResizeBlur, installFullscreenChrome, fullscreenChromeCss } from '@shared/transition';
import { Menu, useMantineColorScheme } from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';
import { THEMES, DEFAULT_THEME_ID, getTheme } from './themes';
import {
  ActionIcon,
  AppShell,
  Badge,
  Button,
  Center,
  Divider,
  Group,
  Modal,
  Progress,
  Select,
  Stack,
  Text,
  Tooltip,
  UnstyledButton
} from '@mantine/core';
import {
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconHeart,
  IconCopy,
  IconPalette,
  IconRefresh,
  IconChevronDown,
  IconEdit,
  IconSettings,
  IconTrash,
  IconX
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import {
  Panel,
  PanelGroup,
  PanelResizeHandle,
  type ImperativePanelGroupHandle
} from 'react-resizable-panels';
import type {
  CollectionWithCount,
  ColorLabel,
  ContainerFolder,
  FileQueryRequest,
  FileRecord,
  FolderTreeNode,
  LibrarySummary,
  CacheProgress,
  ScanProgress,
  TagWithCount
} from '@shared/types';
import type { FileOrientation } from '@shared/orientation';
import type { SupportedExtension } from '@shared/formats';
import {
  DEFAULT_LIGHTING_STYLE,
  isLightingStyle,
  type LightingStyle
} from '@shared/lighting-types';
import { DEFAULT_SORT, isSortSpec, type SortSpec } from '@shared/sort';
import { COLOR_LABELS } from '@shared/ratings';
import { MINI_STATE_EVENT, WindowControls } from './components/WindowControls';
import { closeCoverWindow } from './components/CoverWindow';
import { LibrarySidebar } from './components/LibrarySidebar';
import { Logo } from './components/Logo';
import { FolderContextMenu, type FolderMenuState } from './components/FolderTile';
import { TagsSidebar } from './components/TagsSidebar';
import { ContainersPanel } from './components/ContainersPanel';
import { FolderTreePane } from './components/FolderTreePane';
import { FolderGlyphStyles } from './components/FolderGlyphs';
import { FolderRowList } from './components/FavoritesSidebar';
import { CollapsibleSection } from './components/CollapsibleSection';
import { PrintBedFacet } from './components/PrintBedFacet';
import { modelFitsSpecificBed } from '@shared/print-bed';
import type { ExtractedMetadata } from '@shared/types';
import { usePreferences } from './util/use-preferences';
import { ThumbGrid, type TileClickModifiers } from './components/ThumbGrid';
import { FileListView } from './components/FileListView';
import { ViewSortToolbar, type ViewMode } from './components/ViewSortToolbar';
import { MetadataPanel } from './components/MetadataPanel';
import { PreviewPane } from './components/PreviewPane';
import { SearchBar } from './components/SearchBar';
import { ThumbContextMenu } from './components/ThumbContextMenu';
import { LibrariesHost, PreferencesHost } from './components/PanelHosts';
import { librariesPanel, preferencesPanel, useSettledPanel } from './util/panel-flag';
import { BatchRenameModal } from './components/BatchRenameModal';
import { SmartCollectionModal } from './components/SmartCollectionModal';
import { FullscreenPreviewModal } from './components/FullscreenPreviewModal';
import { DeleteConfirmModal } from './components/DeleteConfirmModal';
import { MoveConfirmModal } from './components/MoveConfirmModal';
import { CompareModal } from './components/CompareModal';
import { FolderRenameGlassModal } from './components/FolderRenameGlassModal';
import { FolderInfoGlassModal } from './components/FolderInfoGlassModal';
// Glass look is always on for now. The on/off switch (theme menu) is commented
// out below; search for "GLASS TOGGLE" to bring it back. NormalLook.tsx exports
// the same names, so the switch renders one or the other.
import { GlassStyles, GLASS_CLASS, GLASS_POPOVER_CLASS } from './components/Glasseffect';
import { ScrollbarStyles } from './components/ScrollbarStyles';
// GLASS TOGGLE: import { GlassStyles as NormalStyles } from './components/NormalLook';
import { ipc } from './ipc-client';
import { matchesAction, type ActionId } from './keybinds';
import { SUPPORTED_EXTENSIONS, isAudioExtension, isVideoExtension } from '@shared/formats';

const SEARCH_DEBOUNCE_MS = 200;
const LIGHTING_STORAGE_KEY = 'wh3d:lightingStyle';
const SORT_STORAGE_KEY = 'wh3d:sort';
const VIEW_STORAGE_KEY = 'wh3d:viewMode';
const WORKSPACE_STORAGE_KEY = 'wh3d:workspace';
const THEME_STORAGE_KEY = 'wh3d:theme';
const LAST_PLACE_KEY = 'gam:lastPlace';

type SavedPlace = {
  libraryId: string;
  path: string;
  collectionId: number | null;
  containerFolderId: number | null;
};

function readLastPlace(): SavedPlace | null {
  try {
    const raw = localStorage.getItem(LAST_PLACE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p || typeof p.libraryId !== 'string') return null;
    return {
      libraryId: p.libraryId,
      path: typeof p.path === 'string' ? p.path : '',
      collectionId: typeof p.collectionId === 'number' ? p.collectionId : null,
      containerFolderId: typeof p.containerFolderId === 'number' ? p.containerFolderId : null
    };
  } catch {
    return null;
  }
}
// GLASS TOGGLE: const GLASS_STORAGE_KEY = 'wh3d:glassUi';

const WINDOW_OPACITY_STORAGE_KEY = 'gam:windowOpacity';
const DEFAULT_WINDOW_OPACITY = 1;
const MIN_WINDOW_OPACITY = 0.4;

/**
 * Theme colors that paint page/panel backgrounds. With window opacity below
 * 100% these are mixed with transparent so the Windows 11 acrylic backdrop
 * shows through. Borders (dark-4) and text (dark-0..3) stay solid.
 */
const SURFACE_VARS = new Set([
  '--mantine-color-body',
  '--mantine-color-dark-5',
  '--mantine-color-dark-6',
  '--mantine-color-dark-7',
  '--mantine-color-dark-8',
  '--mantine-color-dark-9'
]);

function readStoredWindowOpacity(): number {
  try {
    // The opacity setting was removed from Preferences; ignore any saved value.
    const raw = null as string | null;
    if (raw === null) return DEFAULT_WINDOW_OPACITY;
    const n = Number(raw);
    return Number.isFinite(n)
      ? Math.min(1, Math.max(MIN_WINDOW_OPACITY, n))
      : DEFAULT_WINDOW_OPACITY;
  } catch {
    return DEFAULT_WINDOW_OPACITY;
  }
}

function readStoredThemeId(): string {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return raw && THEMES.some((t) => t.id === raw) ? raw : DEFAULT_THEME_ID;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

// GLASS TOGGLE:
// /** Glass look is ON unless the user switched it off. */
// function readStoredGlass(): boolean {
//   try {
//     return localStorage.getItem(GLASS_STORAGE_KEY) !== 'off';
//   } catch {
//     return true;
//   }
// }

const WORKSPACES = {
  triage: { label: 'Triage', outer: [18, 50, 32], inner: [40, 60] },
  preview: { label: 'Preview-heavy', outer: [18, 65, 17], inner: [75, 25] },
  grid: { label: 'Grid only', outer: [14, 80, 6], inner: [10, 90] }
} as const satisfies Record<
  string,
  { label: string; outer: [number, number, number]; inner: [number, number] }
>;

type Workspace = keyof typeof WORKSPACES;

function readStoredWorkspace(): Workspace | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    return raw && raw in WORKSPACES ? (raw as Workspace) : null;
  } catch {
    return null;
  }
}

function readStoredSort(): SortSpec {
  try {
    const raw = localStorage.getItem(SORT_STORAGE_KEY);
    if (!raw) return DEFAULT_SORT;
    const parsed = JSON.parse(raw);
    return isSortSpec(parsed) ? parsed : DEFAULT_SORT;
  } catch {
    return DEFAULT_SORT;
  }
}

function parseMeta(json: string | null): ExtractedMetadata | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as ExtractedMetadata;
  } catch {
    return null;
  }
}

function readStoredViewMode(): ViewMode {
  try {
    const raw = localStorage.getItem(VIEW_STORAGE_KEY);
    return raw === 'list' || raw === 'grid' ? raw : 'grid';
  } catch {
    return 'grid';
  }
}

const MAX_RECENT_FOLDERS = 10;

function favoritesKey(libraryId: string): string {
  return `wh3d:favorites:${libraryId}`;
}

function recentKey(libraryId: string): string {
  return `wh3d:recent:${libraryId}`;
}

/** Favorites and Recent are global: entries are "libraryId|folderPath" keys. */
const GLOBAL_FAV_KEY = 'wh3d:favorites:global';
const GLOBAL_RECENT_KEY = 'wh3d:recent:global';

function folderKey(libraryId: string, path: string): string {
  return `${libraryId}|${path}`;
}

function splitFolderKey(key: string): { libraryId: string; path: string } {
  const i = key.indexOf('|');
  return i < 0
    ? { libraryId: '', path: key }
    : { libraryId: key.slice(0, i), path: key.slice(i + 1) };
}

/** Container files from other libraries carry id = ordinal * SPAN + localId (see main/containers/query.ts). */
const LIB_ID_SPAN = 1000000000;

function decodeFileRecord(f: FileRecord): FileRecord {
  return f.id >= LIB_ID_SPAN ? { ...f, id: f.id % LIB_ID_SPAN } : f;
}

/** libraryId -> local file ids, for sending bulk actions to each file's own library. */
function groupLocalIds(list: FileRecord[]): Map<string, number[]> {
  const m = new Map<string, number[]>();
  for (const f of list) {
    const arr = m.get(f.libraryId) ?? [];
    arr.push(f.id % LIB_ID_SPAN);
    m.set(f.libraryId, arr);
  }
  return m;
}

function readStoredList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

function writeStoredList(key: string, list: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // ignore
  }
}

function readStoredLightingStyle(): LightingStyle {
  try {
    const raw = localStorage.getItem(LIGHTING_STORAGE_KEY);
    return isLightingStyle(raw) ? raw : DEFAULT_LIGHTING_STYLE;
  } catch {
    return DEFAULT_LIGHTING_STYLE;
  }
}

const EXT_FILTER_STORAGE_KEY = 'wh3d:selectedExtensions';

function readStoredExtensions(): Set<SupportedExtension> {
  try {
    const raw = localStorage.getItem(EXT_FILTER_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    const valid = new Set(SUPPORTED_EXTENSIONS as readonly string[]);
    return new Set(parsed.filter((e) => valid.has(e)) as SupportedExtension[]);
  } catch {
    return new Set();
  }
}

/** Audio and video files get a player in the preview pane (and autoplay on click). */
function isPlayableMediaExt(ext: string): boolean {
  const e = ext.replace(/^\./, '').toLowerCase();
  return isAudioExtension(e) || isVideoExtension(e);
}

/** Thumbnail-loading progress shown in the top bar. */
interface ThumbLoad {
  total: number;
  done: number;
}

/** Fallback: build the folder tree on the client from a recursive file query. */
function buildFolderTree(rootName: string, files: FileRecord[]): FolderTreeNode {
  const root: FolderTreeNode = {
    path: '',
    name: rootName,
    immediateFileCount: 0,
    recursiveFileCount: 0,
    children: []
  };
  const map = new Map<string, FolderTreeNode>([['', root]]);
  const ensure = (path: string): FolderTreeNode => {
    const hit = map.get(path);
    if (hit) return hit;
    const idx = path.lastIndexOf('/');
    const parent = ensure(idx < 0 ? '' : path.slice(0, idx));
    const node: FolderTreeNode = {
      path,
      name: path.slice(idx + 1),
      immediateFileCount: 0,
      recursiveFileCount: 0,
      children: []
    };
    parent.children.push(node);
    map.set(path, node);
    return node;
  };
  for (const f of files) ensure(f.parentDir).immediateFileCount++;
  const total = (n: FolderTreeNode): number => {
    n.recursiveFileCount = n.immediateFileCount + n.children.reduce((s, c) => s + total(c), 0);
    return n.recursiveFileCount;
  };
  total(root);
  return root;
}

function findFolderNode(root: FolderTreeNode | null, path: string): FolderTreeNode | null {
  if (!root) return null;
  let cur = root;
  for (const seg of path.split('/').filter(Boolean)) {
    const want = cur.path ? `${cur.path}/${seg}` : seg;
    const next = cur.children.find((c) => c.path === want);
    if (!next) return null;
    cur = next;
  }
  return cur;
}
export function App() {
  useEffect(() => installResizeBlur(), []);
  useEffect(() => installFullscreenChrome(), []);
  // gam-alt-block: Alt on its own does nothing (no menu bar toggle).
  // Alt + another key (Alt+Arrows, a future Alt+F) still works.
  useEffect(() => {
    const stopAlone = (e: KeyboardEvent) => {
      if (e.key === 'Alt') e.preventDefault();
    };
    window.addEventListener('keydown', stopAlone, true);
    window.addEventListener('keyup', stopAlone, true);
    return () => {
      window.removeEventListener('keydown', stopAlone, true);
      window.removeEventListener('keyup', stopAlone, true);
    };
  }, []);
  // Glass effect switch (Preferences > Theme). Saved in localStorage, default on.
  useEffect(() => {
    try {
      document.documentElement.dataset.gamGlass =
        localStorage.getItem('gam:glassUi') === 'off' ? 'off' : 'on';
    } catch {
      document.documentElement.dataset.gamGlass = 'on';
    }
  }, []);
  const [libraries, setLibraries] = useState<LibrarySummary[]>([]);
  // Libraries that are real containers (real folders on disk), from rcList.
  const [realIds, setRealIds] = useState<Set<string>>(() => new Set());
  const refreshRealIds = useCallback(async () => {
    try {
      const r = await (window as any).gam?.rcList?.();
      const list: any[] = Array.isArray(r) ? r : Array.isArray(r?.libraries) ? r.libraries : [];
      setRealIds(
        new Set(
          list
            .map((x) => (typeof x === 'string' ? x : x?.id))
            .filter((x): x is string => typeof x === 'string')
        )
      );
    } catch {
      setRealIds(new Set());
    }
  }, []);
  useEffect(() => {
    void refreshRealIds();
  }, [libraries, refreshRealIds]);
  // In-memory clipboard for models (Ctrl+X / Ctrl+C / Ctrl+V) outside virtual containers.
  const clipRef = useRef<{
    mode: 'move' | 'copy';
    items: { libraryId: string; fileId: number }[];
  } | null>(null);
  const [canPasteReal, setCanPasteReal] = useState(false);
  const [selectedLibraryId, setSelectedLibraryId] = useState<string | null>(null);
  const [folderTree, setFolderTree] = useState<FolderTreeNode | null>(null);
  const [selectedFolderPath, setSelectedFolderPath] = useState<string>('');
  // Collection selection is mutually exclusive with folder selection. The
  // setters below enforce that mutex; never set them both.
  const [selectedCollectionId, setSelectedCollectionId] = useState<number | null>(null);
  // Virtual folders inside the selected container (null = the container's top level).
  const [selectedContainerFolderId, setSelectedContainerFolderId] = useState<number | null>(null);
  const [containerFolders, setContainerFolders] = useState<ContainerFolder[]>([]);
  // True while files are cut (Ctrl+X) and waiting to be pasted into a container folder.
  const [canPaste, setCanPaste] = useState(false);
  const [collections, setCollections] = useState<CollectionWithCount[]>([]);
  const [files, setFiles] = useState<FileRecord[]>([]);
  // Multi-select: the full selection set + the "primary" (most-recently-clicked)
  // tile that drives PreviewPane + single-file MetadataPanel. The anchor for
  // shift-range lives in a ref so it doesn't trigger re-renders.
  const [selectedFileIds, setSelectedFileIds] = useState<Set<number>>(() => new Set());
  const [activeAudio, setActiveAudio] = useState<{ fileId: number; autoPlay: boolean } | null>(null);
  const { prefs } = usePreferences();
  // 'double': a click only selects (metadata), a double click opens in the preview.
  const openOnDouble = (prefs?.openWith ?? 'double') === 'double';
  const [openedFileId, setOpenedFileId] = useState<number | null>(null);
  const [primaryFileId, setPrimaryFileId] = useState<number | null>(null);
  const selectionAnchorRef = useRef<number | null>(null);
  // Play queue ("Play as playlist"): ids of the queued audio files in play order.
  const [playQueue, setPlayQueue] = useState<{ ids: number[]; index: number } | null>(null);
  const playQueueRef = useRef(playQueue);
  playQueueRef.current = playQueue;
  // Set when jumping to a folder/container in ANOTHER library: the library-change
  // reset effect applies it after it has cleared the per-library state.
  const restoreRef = useRef<SavedPlace | null | undefined>(undefined);
  if (restoreRef.current === undefined) restoreRef.current = readLastPlace();
  const pendingNavRef = useRef<{
    libraryId: string;
    path: string;
    collectionId: number | null;
  } | null>(null);
    // True while the window is shrunk into the mini player. The manager UI is
  // hidden behind it, so global shortcuts (rating, Delete, arrows, Space) must
  // not fire, or you could trash files you can't see.
  const miniModeRef = useRef(false);
  // Raised by nav changes (folder/collection/scope), consumed by the
  // files-loaded effect to auto-select the first file. Lives in a ref so IPC-
  // driven reloads (scan-complete, watcher) don't silently change the user's
  // current selection — only deliberate nav arms it.
  const autoSelectFirstRef = useRef(false);
  const [contextMenu, setContextMenu] = useState<{ open: boolean; x: number; y: number }>(
    { open: false, x: 0, y: 0 }
  );
  const preferencesOpen = useSettledPanel(preferencesPanel);
  const librariesOpen = useSettledPanel(librariesPanel);
  const librariesButtonRef = useRef<HTMLButtonElement>(null);
  const preferencesButtonRef = useRef<HTMLButtonElement>(null);
  const [batchRenameOpen, setBatchRenameOpen] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{ open: boolean; files: FileRecord[] }>({
    open: false,
    files: []
  });
  const [moveConfirm, setMoveConfirm] = useState<{
    open: boolean;
    files: FileRecord[];
    toParentDir: string;
  }>({ open: false, files: [], toParentDir: '' });
  const [smartCollectionEditor, setSmartCollectionEditor] = useState<{
    open: boolean;
    existing: CollectionWithCount | null;
  }>({ open: false, existing: null });
  // Folder rename dialog — Electron has no window.prompt(), so this replaces
  // what used to be a plain prompt() call in handleRenameFolder below.
  const [folderRenameModal, setFolderRenameModal] = useState<{
    open: boolean;
    folderPath: string;
    currentName: string;
  }>({ open: false, folderPath: '', currentName: '' });
  const [folderInfo, setFolderInfo] = useState<{ open: boolean; path: string; name: string }>({
    open: false,
    path: '',
    name: ''
  });
  // New-folder dialog (right-click > New folder). Nothing is created until "Create".
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  // Asks the grid to highlight a just-created folder (F2 / slow click then renames it).
  const [newFolderSelect, setNewFolderSelect] = useState<{ path: string; n: number } | null>(null);
  const [folderDeleteConfirm, setFolderDeleteConfirm] = useState({
    open: false,
    containerId: 0,
    folderId: 0,
    name: ''
  });
  const [scanStatus, setScanStatus] = useState<ScanProgress | null>(null);
  const [cacheStatus, setCacheStatus] = useState<CacheProgress | null>(null);
  const [thumbVersions, setThumbVersions] = useState<Map<number, number>>(() => new Map());
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedExtensions, setSelectedExtensions] = useState<Set<SupportedExtension>>(
    () => new Set<SupportedExtension>()
  );
  useEffect(() => {
    try {
      localStorage.setItem(
        EXT_FILTER_STORAGE_KEY,
        JSON.stringify([...selectedExtensions])
      );
    } catch {
      // best-effort; ignore
    }
  }, [selectedExtensions]);

  const [selectedTagIds, setSelectedTagIds] = useState<Set<number>>(() => new Set());
  const [minRating, setMinRating] = useState<number>(0);
  const [selectedColorLabels, setSelectedColorLabels] = useState<Set<ColorLabel>>(
    () => new Set()
  );
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [selectedBedId, setSelectedBedId] = useState<string | null>(null);
  // viewScope sits alongside the folder/collection selection. 'normal' uses
  // the existing folder/collection state. 'tree' = entire current library
  // (recursive). Exposed via the "Show all models in current library" link
  // at the top of the Libraries section.
  const [viewScope, setViewScope] = useState<'normal' | 'tree'>('normal');

  const [allTags, setAllTags] = useState<TagWithCount[]>([]);
  const [tagRefreshKey, setTagRefreshKey] = useState(0);
  const [lightingStyle, setLightingStyleState] = useState<LightingStyle>(() =>
    readStoredLightingStyle()
  );
  const [sort, setSortState] = useState<SortSpec>(() => readStoredSort());
  const [viewMode, setViewModeState] = useState<ViewMode>(() => readStoredViewMode());
  const [workspace, setWorkspaceState] = useState<Workspace | null>(() => readStoredWorkspace());

  // --- Theme switcher state ------------------------------------------------
  const [themeId, setThemeIdState] = useState<string>(() => readStoredThemeId());
  const { setColorScheme } = useMantineColorScheme();
  // Mantine returns a new setColorScheme on every render. Held in a ref so the theme
  // effect below runs only when the theme really changes: each run switches every
  // transition off for a moment and rewrites all the theme colours.
  const setColorSchemeRef = useRef(setColorScheme);
  setColorSchemeRef.current = setColorScheme;

  const [windowOpacity, setWindowOpacityState] = useState<number>(() =>
    readStoredWindowOpacity()
  );
  const setWindowOpacity = useCallback((v: number) => {
    const next = Math.min(1, Math.max(MIN_WINDOW_OPACITY, v));
    setWindowOpacityState(next);
    try {
      localStorage.setItem(WINDOW_OPACITY_STORAGE_KEY, String(next));
    } catch {
      // ignore
    }
  }, []);

  const setThemeId = useCallback((id: string) => {
    setThemeIdState(id);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, id);
    } catch {
      // ignore
    }
  }, []);

  // Glass look is always on for now.
  const glassUi = true;
  // GLASS TOGGLE: on/off switch, persisted like the theme itself.
  // const [glassUi, setGlassUiState] = useState<boolean>(() => readStoredGlass());
  // const toggleGlassUi = useCallback(() => {
  //   setGlassUiState((prev) => {
  //     const next = !prev;
  //     try {
  //       localStorage.setItem(GLASS_STORAGE_KEY, next ? 'on' : 'off');
  //     } catch {
  //       // ignore
  //     }
  //     return next;
  //   });
  // }, []);

  // Applies the active theme: Mantine's own light/dark contrast via
  // useMantineColorScheme, plus our custom CSS var overrides at :root. Every
  // component in the app reads colors through var(--mantine-color-dark-N)
  // etc., so this is the only place that needs to touch the DOM.
  useEffect(() => {
    const theme = getTheme(themeId);
    setColorSchemeRef.current(theme.colorScheme);
    // Tell the page which theme is active, so the folder icons can adapt their colors.
    document.documentElement.dataset.wh3dScheme = theme.colorScheme;
    document.documentElement.dataset.wh3dTheme = theme.id;
    document.documentElement.dataset.wh3dLabel = theme.label;

    const root = document.documentElement.style;
    for (const t of THEMES) {
      for (const key of Object.keys(t.cssVars)) {
        root.removeProperty(key);
      }
    }
    for (const [key, value] of Object.entries(theme.cssVars)) {
      root.setProperty(
        key,
        windowOpacity < 1 && SURFACE_VARS.has(key)
          ? `color-mix(in srgb, ${value} ${Math.round(windowOpacity * 100)}%, transparent)`
          : value
      );
    }

    // Let non-CSS consumers (Three.js's WebGL clear color, which can't
    // read CSS custom properties directly) know the theme changed live.
    window.dispatchEvent(new Event('wh3d:themechange'));

  }, [themeId, windowOpacity]);
  // --------------------------------------------------------------------------

  // gam-titlebar-theme: window buttons take the top bar's color, and get darker
  // while any dialog is open (Windows draws them above the page's dim layer).
  const anyModalOpen =
    preferencesOpen ||
    librariesOpen ||
    batchRenameOpen ||
    fullscreenOpen ||
    compareOpen ||
    deleteConfirm.open ||
    moveConfirm.open ||
    folderRenameModal.open ||
    folderInfo.open ||
    newFolderOpen ||
    folderDeleteConfirm.open;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const el = (document.querySelector('.mantine-AppShell-header') ?? document.body) as HTMLElement;
        const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
        if (!m || m.length < 3) return;
        const [r, g, b] = [Number(m[0]), Number(m[1]), Number(m[2])];
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        const k = anyModalOpen ? 0.6 : 1;
        const hex = (v: number) => Math.round(v * k).toString(16).padStart(2, '0');
        const symbol = lum > 0.55 ? [22, 23, 26] : [236, 236, 238];
        void (window as any).gam?.setTitleBarTheme?.({
          color: '#' + hex(r) + hex(g) + hex(b),
          symbolColor: '#' + hex(symbol[0]) + hex(symbol[1]) + hex(symbol[2])
        });
      } catch {
        // cosmetic only
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [themeId, anyModalOpen]);
  const outerPanelGroupRef = useRef<ImperativePanelGroupHandle>(null);
  const innerPanelGroupRef = useRef<ImperativePanelGroupHandle>(null);

  const applyWorkspace = useCallback((ws: Workspace | null) => {
    setWorkspaceState(ws);
    try {
      if (ws == null) localStorage.removeItem(WORKSPACE_STORAGE_KEY);
      else localStorage.setItem(WORKSPACE_STORAGE_KEY, ws);
    } catch {
      // ignore
    }
    if (ws != null) {
      const preset = WORKSPACES[ws];
      outerPanelGroupRef.current?.setLayout([...preset.outer]);
      innerPanelGroupRef.current?.setLayout([...preset.inner]);
    }
  }, []);

  const setSort = useCallback((next: SortSpec) => {
    setSortState(next);
    try {
      localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const setViewMode = useCallback((next: ViewMode) => {
    setViewModeState(next);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  // Latest decoded selection, readable from callbacks defined before it exists.
  const selectedFilesRef = useRef<FileRecord[]>([]);
  const [favoriteFolders, setFavoriteFoldersState] = useState<string[]>([]);
  const [recentFolders, setRecentFoldersState] = useState<string[]>([]);
  // Filter recent down to non-pinned, capped at MAX_VISIBLE so the section
  // stays compact when pinned to the bottom of the sidebar.
  const visibleRecentFolders = useMemo(
    () => recentFolders.filter((p) => !favoriteFolders.includes(p)).slice(0, 5),
    [recentFolders, favoriteFolders]
  );

  // Load favorites + recent whenever the library changes.
  useEffect(() => {
    if (!selectedLibraryId) {
      setFavoriteFoldersState([]);
      setRecentFoldersState([]);
      return;
    }
    setFavoriteFoldersState(readStoredList(GLOBAL_FAV_KEY));
    setRecentFoldersState(readStoredList(GLOBAL_RECENT_KEY));
  }, [selectedLibraryId]);

  // Append the selected folder to the recent list, but leave it in place if
  // it's already present — re-selecting a folder shouldn't shuffle the list
  // order under the user's cursor.
  useEffect(() => {
    if (!selectedLibraryId || selectedCollectionId != null) return;
    setRecentFoldersState((prev) => {
      const key = folderKey(selectedLibraryId, selectedFolderPath);
      if (prev.includes(key)) return prev;
      const next = [key, ...prev].slice(0, MAX_RECENT_FOLDERS);
      writeStoredList(GLOBAL_RECENT_KEY, next);
      return next;
    });
  }, [selectedLibraryId, selectedFolderPath, selectedCollectionId]);

  // One-time import of the old per-library favorites/recent into the global lists.
  useEffect(() => {
    if (libraries.length === 0) return;
    try {
      if (localStorage.getItem(GLOBAL_FAV_KEY) !== null) return;
    } catch {
      return;
    }
    const favs: string[] = [];
    const recents: string[] = [];
    for (const l of libraries) {
      for (const p of readStoredList(favoritesKey(l.id))) favs.push(folderKey(l.id, p));
      for (const p of readStoredList(recentKey(l.id))) recents.push(folderKey(l.id, p));
    }
    const recentCapped = recents.slice(0, MAX_RECENT_FOLDERS);
    writeStoredList(GLOBAL_FAV_KEY, favs);
    writeStoredList(GLOBAL_RECENT_KEY, recentCapped);
    setFavoriteFoldersState(favs);
    setRecentFoldersState(recentCapped);
  }, [libraries]);

  // Key-based variants used by the global Favorites/Recent lists.
  const toggleFavoriteKey = useCallback((key: string) => {
    setFavoriteFoldersState((prev) => {
      const next = prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key];
      writeStoredList(GLOBAL_FAV_KEY, next);
      return next;
    });
  }, []);

  const isFavoriteKey = useCallback(
    (key: string) => favoriteFolders.includes(key),
    [favoriteFolders]
  );

  const toggleFavoriteFolder = useCallback(
    (path: string) => {
      if (!selectedLibraryId) return;
      setFavoriteFoldersState((prev) => {
        const key = folderKey(selectedLibraryId, path);
        const next = prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key];
        writeStoredList(GLOBAL_FAV_KEY, next);
        return next;
      });
    },
    [selectedLibraryId]
  );

  const isFavoriteFolder = useCallback(
    (path: string) =>
      !!selectedLibraryId && favoriteFolders.includes(folderKey(selectedLibraryId, path)),
    [favoriteFolders, selectedLibraryId]
  );

  useEffect(() => {
    try {
      localStorage.setItem(LIGHTING_STORAGE_KEY, lightingStyle);
    } catch {
      // localStorage may be unavailable; non-fatal — main still gets the value.
    }
    void ipc.setLightingStyle(lightingStyle);
  }, [lightingStyle]);

  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [searchInput]);

  const filterActive =
    searchQuery.trim() !== '' ||
    selectedExtensions.size > 0 ||
    selectedTagIds.size > 0 ||
    minRating > 0 ||
    selectedColorLabels.size > 0 ||
    duplicatesOnly;

  const refreshLibraries = useCallback(async () => {
    const list = await ipc.listLibraries();
    setLibraries(list);
    setSelectedLibraryId((prev) => {
      if (prev && list.some((l) => l.id === prev && l.online)) return prev;
      const saved = restoreRef.current;
      if (!prev && saved && list.some((l) => l.id === saved.libraryId && l.online)) {
        return saved.libraryId;
      }
      return list.find((l) => l.online)?.id ?? list[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    void refreshLibraries();
  }, [refreshLibraries]);

  const refreshTree = useCallback(async (libraryId: string) => {
    let tree: FolderTreeNode | null = null;
    try {
      tree = await ipc.listFolders({ libraryId });
    } catch {
      tree = null;
    }
    // listFolders came back empty/null: build the tree from the files instead.
    if (!tree || tree.recursiveFileCount === 0) {
      try {
        const all = await ipc.queryFiles({
          libraryId,
          parentDir: '',
          recursive: true,
          limit: 100000
        });
        if (all.length > 0) tree = buildFolderTree('', all);
      } catch {
        // leave tree as-is
      }
    }
    setFolderTree(tree);
  }, []);

  const refreshTags = useCallback(async (libraryId: string) => {
    const tags = await ipc.listTags(libraryId);
    setAllTags(tags);
  }, []);

  const refreshCollections = useCallback(async (libraryId: string) => {
    const list = await ipc.listCollections(libraryId);
    setCollections(list);
    // Keep the folders of the open container in step (folders added / renamed / files moved).
    const cid = selectedCollectionIdRef.current;
    if (cid != null) {
      try {
        setContainerFolders(await ipc.listContainerFolders(cid));
      } catch {
        setContainerFolders([]);
      }
    }
  }, []);

  // Read collections via ref so refreshFiles isn't re-created on every list
  // refresh — that would re-trigger every effect that depends on it.
  const collectionsRef = useRef<CollectionWithCount[]>(collections);
  collectionsRef.current = collections;
  const containerFolderRef = useRef<number | null>(null);
  containerFolderRef.current = selectedContainerFolderId;
  const selectedCollectionIdRef = useRef<number | null>(null);
  selectedCollectionIdRef.current = selectedCollectionId;

  // Load the virtual folders when a container is opened.
  useEffect(() => {
    if (selectedCollectionId == null) {
      setContainerFolders([]);
      return;
    }
    let alive = true;
    ipc
      .listContainerFolders(selectedCollectionId)
      .then((r) => {
        if (alive) setContainerFolders(r);
      })
      .catch(() => {
        if (alive) setContainerFolders([]);
      });
    return () => {
      alive = false;
    };
  }, [selectedCollectionId]);

  const refreshFiles = useCallback(
    async (
      libraryId: string,
      parentDir: string,
      collectionId: number | null,
      query: string,
      extensions: Set<SupportedExtension>,
      tagIds: Set<number>,
      minRatingFilter: number,
      colorLabels: Set<ColorLabel>,
      sortSpec: SortSpec,
      scope: 'normal' | 'tree' = 'normal',
      duplicatesOnly = false
    ) => {
      if (scope === 'tree') {
        const list = await ipc.queryFiles({
          libraryId,
          parentDir,
          recursive: true,
          query: query.trim() || undefined,
          extensions: extensions.size > 0 ? [...extensions] : undefined,
          tagIds: tagIds.size > 0 ? [...tagIds] : undefined,
          minRating: minRatingFilter > 0 ? minRatingFilter : undefined,
          colorLabels: colorLabels.size > 0 ? [...colorLabels] : undefined,
          duplicatesOnly: duplicatesOnly || undefined,
          sort: sortSpec,
          limit: 2000
        });
        setFiles(list);
        return;
      }
      // Smart-collection merge: if the active collection is smart, its saved
      // query rules merge with the ad-hoc filters (sidebar facets / search).
      // Ad-hoc filters WIN — the user is narrowing the smart result.
      const activeCol =
        collectionId != null
          ? collectionsRef.current.find((c) => c.id === collectionId) ?? null
          : null;
      const smartQuery = activeCol?.smartQuery ?? null;
      const isSmartView = smartQuery != null;

      const filtersOn =
        query.trim() !== '' ||
        extensions.size > 0 ||
        tagIds.size > 0 ||
        minRatingFilter > 0 ||
        colorLabels.size > 0 ||
        duplicatesOnly;
      // Default-sort-by-filename in a manual collection means "use position".
      // For smart collections position doesn't apply, so fall through to the
      // normal sort path.
      const explicitSort =
        sortSpec.field !== DEFAULT_SORT.field || sortSpec.direction !== DEFAULT_SORT.direction
          ? sortSpec
          : collectionId != null && !isSmartView
            ? undefined
            : sortSpec;

      const mergedExtensions =
        extensions.size > 0
          ? [...extensions]
          : isSmartView && smartQuery.extensions && smartQuery.extensions.length > 0
            ? smartQuery.extensions
            : undefined;
      const mergedTagIds =
        tagIds.size > 0
          ? [...tagIds]
          : isSmartView && smartQuery.tagIds && smartQuery.tagIds.length > 0
            ? smartQuery.tagIds
            : undefined;
      const mergedMinRating =
        minRatingFilter > 0
          ? minRatingFilter
          : isSmartView && smartQuery.minRating && smartQuery.minRating > 0
            ? smartQuery.minRating
            : undefined;
      const mergedColorLabels =
        colorLabels.size > 0
          ? [...colorLabels]
          : isSmartView && smartQuery.colorLabels && smartQuery.colorLabels.length > 0
            ? smartQuery.colorLabels
            : undefined;
      const mergedSearch =
        query.trim() !== ''
          ? query.trim()
          : isSmartView && smartQuery.search && smartQuery.search.trim() !== ''
            ? smartQuery.search.trim()
            : undefined;

      const req: FileQueryRequest = {
        libraryId,
        // For smart collections we never pass collectionId to the query — its
        // saved rules become regular filters. Manual collections still scope
        // by collectionId so position-ordering and membership rules apply.
        ...(collectionId != null && !isSmartView
          ? {
              collectionId,
              // Searching / filtering looks through the whole container; otherwise show one folder level.
              containerFolderId: filtersOn ? undefined : containerFolderRef.current
            }
          : { parentDir, recursive: filtersOn || isSmartView }),
        query: mergedSearch,
        extensions: mergedExtensions,
        tagIds: mergedTagIds,
        minRating: mergedMinRating,
        colorLabels: mergedColorLabels,
        duplicatesOnly: duplicatesOnly || undefined,
        sort: explicitSort,
        limit: 2000
      };
      const list = await ipc.queryFiles(req);
      setFiles(list);
    },
    []
  );

  const refreshScanStatus = useCallback(async (libraryId: string) => {
    const status = await ipc.getScanStatus(libraryId);
    setScanStatus(status);
    const cache = await ipc.getCacheStatus(libraryId);
    setCacheStatus(cache);
  }, []);

  // --- Thumbnail loading progress -------------------------------------------
  // Drives the "Loading thumbnails · done/total" bar in the top bar. The total
  // is counted from the library's files that still lack a thumbnail; each
  // thumb-rendered / thumb-failed event then ticks `done` up. Recounts are
  // throttled and triggered by scans, file changes, library switches and
  // re-render requests, so the bar appears whenever assets are loading and
  // disappears on its own once everything has a thumbnail.
  const [thumbLoad, setThumbLoad] = useState<ThumbLoad | null>(null);
  // The cover window belongs to the library it was opened in.
  useEffect(() => closeCoverWindow(), [selectedLibraryId]);
  const selectedLibraryIdRef = useRef<string | null>(null);
  selectedLibraryIdRef.current = selectedLibraryId;
  const recountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRecountRef = useRef(0);
  const hadThumbLoadRef = useRef(false);

  // The counter only counts files in the current list (the scope the queue works on).
  const filesRef = useRef<FileRecord[]>([]);
  filesRef.current = files;
  // "libraryId:fileId" of files rendered/failed this session (the list itself is not reloaded per thumb).
  const doneThumbsRef = useRef<Set<string>>(new Set());

  const recountThumbs = useCallback(async (libraryId: string) => {
    lastRecountRef.current = Date.now();
    if (selectedLibraryIdRef.current !== libraryId) return;
    let pending = 0;
    for (const f of filesRef.current) {
      if (f.libraryId !== libraryId) continue;
      if (f.hasThumb || f.thumbError) continue;
      if (doneThumbsRef.current.has(`${f.libraryId}:${f.id % LIB_ID_SPAN}`)) continue;
      pending++;
    }
    setThumbLoad((prev) => {
      if (pending === 0) return null;
      const done = prev ? Math.min(prev.done, prev.total) : 0;
      return { total: done + pending, done };
    });
  }, []);

  const scheduleThumbRecount = useCallback(() => {
    if (!selectedLibraryIdRef.current || recountTimerRef.current) return;
    const wait = Math.max(1000, 5000 - (Date.now() - lastRecountRef.current));
    recountTimerRef.current = setTimeout(() => {
      recountTimerRef.current = null;
      const id = selectedLibraryIdRef.current;
      if (id) void recountThumbs(id);
    }, wait);
  }, [recountThumbs]);

  const bumpThumbDone = useCallback(() => {
    setThumbLoad((prev) => {
      if (!prev) return prev;
      const done = prev.done + 1;
      return done >= prev.total ? null : { total: prev.total, done };
    });
  }, []);

  // When the bar finishes, recount once more to catch retries / stragglers.
  useEffect(() => {
    if (thumbLoad) {
      hadThumbLoadRef.current = true;
      return;
    }
    if (hadThumbLoadRef.current) {
      hadThumbLoadRef.current = false;
      scheduleThumbRecount();
    }
  }, [thumbLoad, scheduleThumbRecount]);

  useEffect(() => {
    return () => {
      if (recountTimerRef.current) clearTimeout(recountTimerRef.current);
    };
  }, []);
  // --------------------------------------------------------------------------

  const clearSelection = useCallback(() => {
    setSelectedFileIds(new Set());
    setPrimaryFileId(null);
    selectionAnchorRef.current = null;
  }, []);

  // Library changed → reset everything per-library.
  //
  // NOTE: selectedExtensions is intentionally NOT reset here. It's persisted
  // globally (not per-library) via EXT_FILTER_STORAGE_KEY, so wiping it here
  // fought the persistence and reset the filter on every library switch even
  // though the point of that key is for it to survive across switches/restarts.
  useEffect(() => {
    setFolderTree(null);
    setFiles([]);
    setSelectedFolderPath('');
    setSelectedCollectionId(null);
    setSelectedContainerFolderId(null);
    setCollections([]);
    clearSelection();
    setScanStatus(null);
    setThumbLoad(null);
    setThumbVersions(new Map());
    setSearchInput('');
    setSearchQuery('');
    setSelectedTagIds(new Set());
    setMinRating(0);
    setSelectedColorLabels(new Set());
    setDuplicatesOnly(false);
    setAllTags([]);
    // Jumped here from another library's favorite/recent/container item.
    let restoredFolderId: number | null = null;
    if (
      !pendingNavRef.current &&
      restoreRef.current &&
      restoreRef.current.libraryId === selectedLibraryId
    ) {
      const r = restoreRef.current;
      restoreRef.current = null;
      pendingNavRef.current = { libraryId: r.libraryId, path: r.path, collectionId: r.collectionId };
      restoredFolderId = r.containerFolderId;
    }
    const pending = pendingNavRef.current;
    if (pending && pending.libraryId === selectedLibraryId) {
      pendingNavRef.current = null;
      setSelectedFolderPath(pending.path);
      setSelectedCollectionId(pending.collectionId);
      setSelectedContainerFolderId(restoredFolderId);
    }
    if (!selectedLibraryId) return;
    void refreshTree(selectedLibraryId);
    void refreshTags(selectedLibraryId);
    void refreshCollections(selectedLibraryId);
    void refreshScanStatus(selectedLibraryId);
    void recountThumbs(selectedLibraryId);
  }, [
    selectedLibraryId,
    refreshTree,
    refreshTags,
    refreshCollections,
    refreshScanStatus,
    recountThumbs,
    clearSelection
  ]);

  // Any change in folder/collection/query/filter/sort/scope → reload the grid.
  useEffect(() => {
    if (!selectedLibraryId) return;
    void refreshFiles(
      selectedLibraryId,
      selectedFolderPath,
      selectedCollectionId,
      searchQuery,
      selectedExtensions,
      selectedTagIds,
      minRating,
      selectedColorLabels,
      sort,
      viewScope,
      duplicatesOnly
    );
    clearSelection();
    autoSelectFirstRef.current = true;
    // Browsing somewhere else ends the queue (the player is tied to the current list).
    setPlayQueue(null);
    // Stop thumbnail work right away; the new list sets the scope again when it arrives.
    void ipc.bumpVisibleThumbs(selectedLibraryId, []);
    setThumbLoad(null);
  }, [
    selectedLibraryId,
    selectedFolderPath,
    selectedCollectionId,
    searchQuery,
    selectedExtensions,
    selectedTagIds,
    minRating,
    selectedColorLabels,
    sort,
    viewScope,
    duplicatesOnly,
    selectedContainerFolderId,
    refreshFiles,
    clearSelection
  ]);

  // Remember the last place so it can be restored on launch.
  useEffect(() => {
    if (!selectedLibraryId) return;
    try {
      localStorage.setItem(
        LAST_PLACE_KEY,
        JSON.stringify({
          libraryId: selectedLibraryId,
          path: selectedFolderPath,
          collectionId: selectedCollectionId,
          containerFolderId: selectedContainerFolderId
        })
      );
    } catch {
      // ignore
    }
  }, [selectedLibraryId, selectedFolderPath, selectedCollectionId, selectedContainerFolderId]);

  // When a nav-triggered file list arrives, auto-promote the first file to
  // primary so the preview pane updates without an explicit click. The flag
  // ensures this only happens once per navigation — subsequent IPC reloads
  // (scan, watcher) leave the selection alone.
  useEffect(() => {
    if (!autoSelectFirstRef.current) return;
    if (files.length === 0) return;
    autoSelectFirstRef.current = false;

    const first = files[0];
    setSelectedFileIds(new Set([first.id]));
    setPrimaryFileId(first.id);
    setOpenedFileId(first.id);
    selectionAnchorRef.current = first.id;

    // Select initial audio/video file on folder load WITHOUT starting playback
    if (isPlayableMediaExt(first.ext)) {
      setActiveAudio({ fileId: first.id % LIB_ID_SPAN, autoPlay: false });
    }
  }, [files]);

  // The current list is the thumbnail scope: only these files get thumbnails, top 100 first.
  useEffect(() => {
    if (!selectedLibraryId) return;
    void ipc.bumpVisibleThumbs(
      selectedLibraryId,
      files.filter((f) => f.libraryId === selectedLibraryId).map((f) => f.id % LIB_ID_SPAN)
    );
    void recountThumbs(selectedLibraryId);
  }, [selectedLibraryId, files, recountThumbs]);

  // Latest state visible to the IPC listener without re-binding on each keystroke.
  const stateRef = useRef({
    selectedLibraryId,
    selectedFolderPath,
    selectedCollectionId,
    primaryFileId,
    searchQuery,
    selectedExtensions,
    selectedTagIds,
    minRating,
    selectedColorLabels,
    sort,
    viewScope,
    duplicatesOnly
  });
  stateRef.current = {
    selectedLibraryId,
    selectedFolderPath,
    selectedCollectionId,
    primaryFileId,
    searchQuery,
    selectedExtensions,
    selectedTagIds,
    minRating,
    selectedColorLabels,
    sort,
    viewScope,
    duplicatesOnly
  };

  useEffect(() => {
    return ipc.onLibraryEvent((event) => {
      const s = stateRef.current;

      // Events that should show regardless of which library is selected.
      // Integrity warnings and trash/undo toasts are app-wide signals.
      if (event.kind === 'integrity-failed') {
        notifications.show({
          color: 'red',
          title: `Library "${event.libraryName}" failed integrity check`,
          message: `${event.error}. Recent backups are in the GAM app data folder under libraries/<id>/backups. Reporting an issue? Attach a log from Help → Open Logs Folder.`,
          autoClose: false
        });
        return;
      }
      if (event.kind === 'file-trashed') {
        const name = event.relPath.split('/').pop() ?? event.relPath;
        const id = `file-trashed-${event.libraryId}-${event.relPath}`;
        notifications.show({
          id,
          color: 'yellow',
          title: `Moved to Trash`,
          message: `${name} — restore from Trash if you didn't mean to delete it.`,
          autoClose: 8000,
          onClick: () => {
            void ipc.openTrash();
            notifications.hide(id);
          }
        });
        return;
      }
      if (event.kind === 'undo-completed') {
        notifications.show({
          color: 'green',
          title: 'Undone',
          message: event.label,
          autoClose: 2500
        });
        return;
      }
      if (event.kind === 'undo-failed') {
        notifications.show({
          color: 'red',
          title: `Could not undo: ${event.label}`,
          message: event.error
        });
        return;
      }

      // Changes made to a container file that lives in ANOTHER library.
      if (event.libraryId !== s.selectedLibraryId && s.selectedLibraryId) {
        if (event.kind === 'collections-changed') void refreshCollections(s.selectedLibraryId);
        if (
          (event.kind === 'collections-changed' || event.kind === 'files-changed') &&
          s.selectedCollectionId != null
        ) {
          void refreshFiles(
            s.selectedLibraryId,
            s.selectedFolderPath,
            s.selectedCollectionId,
            s.searchQuery,
            s.selectedExtensions,
            s.selectedTagIds,
            s.minRating,
            s.selectedColorLabels,
            s.sort,
            s.viewScope,
            s.duplicatesOnly
          );
        }
        if (event.kind === 'collections-changed' || event.kind === 'files-changed') return;
      }
      if (event.libraryId !== s.selectedLibraryId) return;

      const reloadFiles = () =>
        void refreshFiles(
          event.libraryId,
          s.selectedFolderPath,
          s.selectedCollectionId,
          s.searchQuery,
          s.selectedExtensions,
          s.selectedTagIds,
          s.minRating,
          s.selectedColorLabels,
          s.sort,
          s.viewScope,
          s.duplicatesOnly
        );

      if (event.kind === 'scan-progress') {
        setScanStatus(event.progress);
        return;
      }
      if (event.kind === 'scan-complete') {
        setScanStatus(event.progress);
        void refreshTree(event.libraryId);
        reloadFiles();
        scheduleThumbRecount();
        return;
      }
      if (event.kind === 'scan-cancelled') {
        setScanStatus(event.progress);
        notifications.show({
          color: 'gray',
          title: 'Scan cancelled',
          message: `Stopped after ${event.progress.filesSeen} files. Files already read stay in your library.`,
          autoClose: 3000
        });
        return;
      }
      if (event.kind === 'cache-rebuild-progress') {
        setCacheStatus(event.progress);
        return;
      }
      if (event.kind === 'cache-rebuild-complete') {
        setCacheStatus(event.progress);
        if (event.progress.state === 'cancelled') {
          notifications.show({
            color: 'gray',
            title: 'Thumbnail rebuild cancelled',
            message: `Rendered ${event.progress.done} of ${event.progress.total} before stopping.`,
            autoClose: 3000
          });
        }
        return;
      }
      if (event.kind === 'files-changed') {
        void refreshTree(event.libraryId);
        reloadFiles();
        scheduleThumbRecount();
        return;
      }
      if (event.kind === 'thumb-rendered') {
        setThumbVersions((prev) => {
          const next = new Map(prev);
          next.set(event.fileId, (next.get(event.fileId) ?? 0) + 1);
          return next;
        });
        doneThumbsRef.current.add(`${event.libraryId}:${event.fileId}`);
        bumpThumbDone();
        if (event.fileId === s.primaryFileId) reloadFiles();
        return;
      }
      if (event.kind === 'thumb-failed') {
        doneThumbsRef.current.add(`${event.libraryId}:${event.fileId}`);
        bumpThumbDone();
        return;
      }
      if (event.kind === 'tags-changed') {
        void refreshTags(event.libraryId);
        if (event.fileId === undefined || event.fileId === s.primaryFileId) {
          setTagRefreshKey((n) => n + 1);
        }
        if (s.selectedTagIds.size > 0 || s.searchQuery.trim() !== '') reloadFiles();
        return;
      }
      if (event.kind === 'collections-changed') {
        void refreshCollections(event.libraryId);
        // If the active collection's contents may have changed, reload the grid.
        if (s.selectedCollectionId != null) reloadFiles();
        return;
      }
    });
  }, [
    refreshTree,
    refreshFiles,
    refreshTags,
    refreshCollections,
    scheduleThumbRecount,
    bumpThumbDone
  ]);

  // Folder/collection/scope mutex helpers — exactly one selection mode is
  // active at a time. Picking a folder or collection drops out of tree/all-libs
  // mode; activating a scope link clears folder + collection.
  const selectFolder = useCallback((path: string) => {
    setSelectedFolderPath(path);
    setSelectedCollectionId(null);
    setViewScope('normal');
  }, []);

  const selectCollection = useCallback((id: number | null) => {
    setSelectedCollectionId(id);
    setSelectedContainerFolderId(null);
    if (id != null) {
      setSelectedFolderPath('');
      setViewScope('normal');
    }
  }, []);

  // Index the current folder (and its subfolders) for "Show all files" and the filters.
  // Folders are normally indexed only when opened, so this reads the rest of the folder tree in
  // the background. It can be stopped at any time: clear the filters, turn Show all off, click
  // another folder, use the X in the top bar, or the Stop button in the notice (big folders).
  const indexRequestedRef = useRef<Set<string>>(new Set());
  const indexActiveRef = useRef<string | null>(null);
  const indexSawScanRef = useRef(false);
  const folderTreeRef = useRef<FolderTreeNode | null>(null);
  folderTreeRef.current = folderTree;
  const scanStatusRef = useRef<ScanProgress | null>(null);
  scanStatusRef.current = scanStatus;

  useEffect(() => {
    if (!selectedLibraryId) return;
    const wantAll = (viewScope === 'tree' || filterActive) && selectedCollectionId == null;

    if (!wantAll) {
      // The user undid it: stop reading.
      const active = indexActiveRef.current;
      if (active) {
        indexActiveRef.current = null;
        indexSawScanRef.current = false;
        indexRequestedRef.current.delete(active);
        notifications.hide('index-all');
        if (scanStatusRef.current?.state === 'scanning') {
          void ipc.cancelScan(splitFolderKey(active).libraryId);
        }
      }
      return;
    }

    const libraryId = selectedLibraryId;
    const key = folderKey(libraryId, selectedFolderPath);
    if (indexRequestedRef.current.has(key)) return;
    // An older request for another folder is replaced by this one.
    const prev = indexActiveRef.current;
    if (prev && prev !== key) indexRequestedRef.current.delete(prev);
    indexRequestedRef.current.add(key);
    indexActiveRef.current = key;
    indexSawScanRef.current = false;

    notifications.hide('index-all');
    const total = findFolderNode(folderTreeRef.current, selectedFolderPath)?.recursiveFileCount ?? 0;
    if (total > 2000) {
      const stop = (): void => {
        notifications.hide('index-all');
        indexRequestedRef.current.delete(key);
        indexActiveRef.current = null;
        indexSawScanRef.current = false;
        void ipc.cancelScan(libraryId);
        setViewScope('normal');
        setSelectedExtensions(new Set());
        setSelectedTagIds(new Set());
        setMinRating(0);
        setSelectedColorLabels(new Set());
        setDuplicatesOnly(false);
        setSearchInput('');
        setSearchQuery('');
      };
      notifications.show({
        id: 'index-all',
        color: 'indigo',
        title: 'Reading this folder',
        autoClose: false,
        message: (
          <Stack gap={6}>
            <Text size="sm">
              About {total.toLocaleString()} files. This runs in the background, so you can keep
              working. Thumbnails appear as files are read.
            </Text>
            <Group>
              <Button size="compact-xs" variant="light" color="gray" onClick={stop}>
                Stop and undo
              </Button>
            </Group>
          </Stack>
        )
      });
    }

    void ipc
      .rescanFolder(libraryId, selectedFolderPath === '' ? '*' : `*/${selectedFolderPath}`)
      .then((r) => {
        if (!r.ok) {
          indexRequestedRef.current.delete(key);
          if (indexActiveRef.current === key) indexActiveRef.current = null;
          notifications.hide('index-all');
        }
      });
  }, [selectedLibraryId, selectedFolderPath, selectedCollectionId, viewScope, filterActive]);

  // When the reading finishes (or is cancelled from the top bar), close the notice.
  useEffect(() => {
    if (!indexActiveRef.current) return;
    if (scanStatus?.state === 'scanning') {
      indexSawScanRef.current = true;
      return;
    }
    if (!indexSawScanRef.current) return;
    indexActiveRef.current = null;
    indexSawScanRef.current = false;
    notifications.hide('index-all');
    if (scanStatus?.state === 'watching') {
      notifications.show({
        color: 'green',
        title: 'Done reading folders',
        message: `${scanStatus.filesSeen.toLocaleString()} files can now be filtered and listed.`,
        autoClose: 3000
      });
    }
  }, [scanStatus]);
  // Jump to a folder from the global Favorites/Recent lists. Entries from another
  // library switch the library first; the reset effect then applies the folder.
  const openFolderKey = useCallback(
    (key: string) => {
      const { libraryId, path } = splitFolderKey(key);
      if (!libraryId || libraryId === selectedLibraryIdRef.current) {
        selectFolder(path);
        return;
      }
      const target = libraries.find((l) => l.id === libraryId);
      if (!target || !target.online) {
        notifications.show({
          color: 'orange',
          title: 'Library offline',
          message: `${target?.name ?? 'That library'} is not available.`
        });
        return;
      }
      pendingNavRef.current = { libraryId, path, collectionId: null };
      setSelectedLibraryId(libraryId);
    },
    [libraries, selectFolder]
  );

  // Click on an item inside a container: switch to its library, then open the container.
  const handlePickContainerItem = useCallback(
    (libraryId: string, collectionId: number) => {
      if (libraryId === selectedLibraryIdRef.current) {
        selectCollection(collectionId);
        return;
      }
      const target = libraries.find((l) => l.id === libraryId);
      if (!target || !target.online) {
        notifications.show({
          color: 'orange',
          title: 'Library offline',
          message: `${target?.name ?? 'That library'} is not available.`
        });
        return;
      }
      pendingNavRef.current = { libraryId, path: '', collectionId };
      setSelectedLibraryId(libraryId);
    },
    [libraries, selectCollection]
  );

  const libraryNameMap = useMemo(
    () => Object.fromEntries(libraries.map((l) => [l.id, l.name])) as Record<string, string>,
    [libraries]
  );
  const currentFolderKey =
    selectedLibraryId && selectedCollectionId == null && viewScope === 'normal'
      ? folderKey(selectedLibraryId, selectedFolderPath)
      : '';

  // Toggle: first click shows every model in the library, second click goes back
  // to where you were (the folder or container you left).
  const preTreeRef = useRef<{ folder: string; collectionId: number | null }>({
    folder: '',
    collectionId: null
  });
  const selectAllInCurrentLibrary = useCallback(() => {
    if (viewScope === 'tree') {
      const prev = preTreeRef.current;
      setViewScope('normal');
      setSelectedFolderPath(prev.folder);
      setSelectedCollectionId(prev.collectionId);
      return;
    }
    preTreeRef.current = { folder: selectedFolderPath, collectionId: selectedCollectionId };
    setViewScope('tree');
    setSelectedCollectionId(null);
  }, [viewScope, selectedFolderPath, selectedCollectionId]);

  // --- Navigation history (Explorer style) --------------------------------
  // Every location change (folder / container / all-models) is recorded.
  // Alt+Left = back, Alt+Right = forward, Alt+Up = up, Backspace = back,
  // and the mouse back/forward buttons do the same.
  type NavEntry = {
    folder: string;
    collectionId: number | null;
    scope: 'normal' | 'tree';
    containerFolderId: number | null;
  };
  const ROOT_ENTRY: NavEntry = { folder: '', collectionId: null, scope: 'normal', containerFolderId: null };
  const [nav, setNav] = useState<{
    libraryId: string | null;
    stack: NavEntry[];
    index: number;
  }>({ libraryId: null, stack: [ROOT_ENTRY], index: 0 });
  const navRef = useRef(nav);
  navRef.current = nav;

  useEffect(() => {
    const entry: NavEntry = {
      folder: selectedFolderPath,
      collectionId: selectedCollectionId,
      scope: viewScope,
      containerFolderId: selectedContainerFolderId
    };
    setNav((prev) => {
      if (prev.libraryId !== selectedLibraryId) {
        // New library always starts at its root.
        return { libraryId: selectedLibraryId, stack: [ROOT_ENTRY], index: 0 };
      }
      const cur = prev.stack[prev.index];
      if (
        cur &&
        cur.folder === entry.folder &&
        cur.collectionId === entry.collectionId &&
        cur.scope === entry.scope &&
        cur.containerFolderId === entry.containerFolderId
      ) {
        return prev;
      }
      const stack = [...prev.stack.slice(0, prev.index + 1), entry].slice(-100);
      return { ...prev, stack, index: stack.length - 1 };
    });
  }, [selectedLibraryId, selectedFolderPath, selectedCollectionId, viewScope, selectedContainerFolderId]);

  const applyNavEntry = useCallback((e: NavEntry) => {
    setSelectedFolderPath(e.folder);
    setSelectedCollectionId(e.collectionId);
    setSelectedContainerFolderId(e.containerFolderId ?? null);
    setViewScope(e.scope);
  }, []);

  const goBack = useCallback(() => {
    const n = navRef.current;
    if (n.index <= 0) return;
    const index = n.index - 1;
    setNav({ ...n, index });
    applyNavEntry(n.stack[index]);
  }, [applyNavEntry]);

  const goForward = useCallback(() => {
    const n = navRef.current;
    if (n.index >= n.stack.length - 1) return;
    const index = n.index + 1;
    setNav({ ...n, index });
    applyNavEntry(n.stack[index]);
  }, [applyNavEntry]);

  const goUp = useCallback(() => {
    if (selectedCollectionId != null && selectedContainerFolderId != null) {
      // Inside a container folder: up goes to the folder above it.
      const cur = containerFolders.find((f) => f.id === selectedContainerFolderId);
      setSelectedContainerFolderId(cur?.parentId ?? null);
      return;
    }
    if (viewScope !== 'normal' || selectedCollectionId != null) {
      selectFolder('');
      return;
    }
    if (selectedFolderPath === '') return;
    const i = selectedFolderPath.lastIndexOf('/');
    selectFolder(i < 0 ? '' : selectedFolderPath.slice(0, i));
  }, [viewScope, selectedCollectionId, selectedContainerFolderId, containerFolders, selectedFolderPath, selectFolder]);

  useEffect(() => {
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        goBack();
      } else if (e.button === 4) {
        e.preventDefault();
        goForward();
      }
    };
    window.addEventListener('mouseup', onMouseUp);
    return () => window.removeEventListener('mouseup', onMouseUp);
  }, [goBack, goForward]);
  // --------------------------------------------------------------------------

  // Release keyboard focus from buttons / radio buttons / checkboxes / sliders right
  // after a mouse click, so W A S D (3D camera) and the other shortcuts keep working
  // after you click things like Lit or Normals.
  useEffect(() => {
    const onClick = () => {
      window.setTimeout(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return;
        if (el.closest('[role="dialog"]')) return;
        const nonTextInput =
          el instanceof HTMLInputElement &&
          ['radio', 'checkbox', 'range', 'button'].includes(el.type);
        if (nonTextInput || el instanceof HTMLButtonElement) el.blur();
      }, 0);
    };
    window.addEventListener('click', onClick);
    return () => window.removeEventListener('click', onClick);
  }, []);

  // Show a file in the preview; audio / video start playing.
  const openFile = useCallback(
    (fileId: number) => {
      const file = files.find((f) => f.id === fileId);
      if (!file) return;
      // Queue running: opening a queued track jumps to it, any other file ends the queue.
      setPlayQueue((q) => {
        if (!q) return q;
        const i = q.ids.indexOf(fileId);
        return i < 0 ? null : { ...q, index: i };
      });
      setSelectedFileIds(new Set([fileId]));
      setPrimaryFileId(fileId);
      setOpenedFileId(fileId);
      selectionAnchorRef.current = fileId;
      if (isPlayableMediaExt(file.ext)) {
        setActiveAudio({ fileId: file.id % LIB_ID_SPAN, autoPlay: true });
      }
    },
    [files]
  );

  // Single source of truth for tile-click selection logic, shared by every
  // ThumbGrid interaction. Shift-range walks the visible `files` array between
  // the anchor and the click target (inclusive).
  const handleTileClick = useCallback(
    (fileId: number, mods: TileClickModifiers) => {
      // 1. Right Click: Do NOT change active audio or interrupt playback
      if (mods.isRightClick) {
        setSelectedFileIds((prev) => (prev.has(fileId) ? prev : new Set([fileId])));
        return;
      }

      const ordered = files;
      const clickedFile = ordered.find((f) => f.id === fileId);

      // 2. Shift / Ctrl Selection logic
      if (mods.shift) {
        const anchor =
          selectionAnchorRef.current != null &&
          ordered.some((f) => f.id === selectionAnchorRef.current)
            ? selectionAnchorRef.current
            : primaryFileId ?? fileId;
        const ai = ordered.findIndex((f) => f.id === anchor);
        const bi = ordered.findIndex((f) => f.id === fileId);
        if (ai >= 0 && bi >= 0) {
          const [lo, hi] = ai <= bi ? [ai, bi] : [bi, ai];
          const next = new Set<number>();
          for (let i = lo; i <= hi; i++) next.add(ordered[i].id);
          setSelectedFileIds(next);
          setPrimaryFileId(fileId);
          return;
        }
      }

      if (mods.meta || mods.ctrl) {
        setSelectedFileIds((prev) => {
          const next = new Set(prev);
          if (next.has(fileId)) {
            next.delete(fileId);
            setPrimaryFileId(next.size > 0 ? [...next][next.size - 1] : null);
          } else {
            next.add(fileId);
            setPrimaryFileId(fileId);
          }
          return next;
        });
        selectionAnchorRef.current = fileId;
        return;
      }

      // 3. Normal Left Click: select; in single-click mode also open.
      setSelectedFileIds(new Set([fileId]));
      setPrimaryFileId(fileId);
      selectionAnchorRef.current = fileId;
      if (!openOnDouble && clickedFile) openFile(fileId);
    },
    [files, primaryFileId, openOnDouble, openFile]
  );

  // Right-click on a tile: open the bulk context menu. Per user preference,
  // keep the current selection unchanged — except when nothing is selected, in
  // which case we promote the right-clicked tile so the menu has something to
  // act on (otherwise right-click would silently do nothing).
  const handleTileContextMenu = useCallback(
    (fileId: number, x: number, y: number) => {
      setSelectedFileIds((prev) => {
        if (prev.has(fileId)) return prev;
        return new Set([fileId]);
      });
      setContextMenu({ open: true, x, y });
    },
    []
  );
  // Drag-a-box selection from the grid: replace the whole file selection at once.
  const selectFileIds = useCallback((ids: number[]) => {
    setSelectedFileIds(new Set(ids));
    // Keep the current preview if that file is still selected, so the box does not open another file.
    setPrimaryFileId((prev) =>
      prev != null && ids.includes(prev) ? prev : ids.length > 0 ? ids[ids.length - 1] : null
    );
    selectionAnchorRef.current = ids.length > 0 ? ids[0] : null;
  }, []);

  // --- Play queue ("Play as playlist") ---------------------------------------
  const startQueueAt = useCallback((ids: number[], index: number) => {
    const id = ids[index];
    if (id === undefined) return;
    setPlayQueue({ ids, index });
    setPrimaryFileId(id);
    setOpenedFileId(id);
    setActiveAudio({ fileId: id % LIB_ID_SPAN, autoPlay: true });
  }, []);

  const playSelectionAsPlaylist = useCallback(() => {
    const ids = files
      .filter(
        (f) => selectedFileIds.has(f.id) && isAudioExtension(f.ext.replace(/^\./, '').toLowerCase())
      )
      .map((f) => f.id);
    if (ids.length < 2) {
      notifications.show({
        color: 'orange',
        title: 'Play as playlist',
        message: 'Select at least 2 audio files.',
        autoClose: 3000
      });
      return;
    }
    startQueueAt(ids, 0);
  }, [files, selectedFileIds, startQueueAt]);

  const playQueueStep = useCallback(
    (dir: 1 | -1) => {
      const q = playQueueRef.current;
      if (!q || q.ids.length === 0) return;
      startQueueAt(q.ids, (q.index + dir + q.ids.length) % q.ids.length);
    },
    [startQueueAt]
  );

  // A track played to its end. Last track: wrap around only when repeat is on.
  const handleQueueEnded = useCallback(
    (repeat: boolean) => {
      const q = playQueueRef.current;
      if (!q) return;
      if (q.index + 1 >= q.ids.length && !repeat) return;
      playQueueStep(1);
    },
    [playQueueStep]
  );

  // Only handed to the player while the previewed file really is the queue's current track.
  const audioQueue = useMemo(
    () =>
      playQueue && playQueue.ids[playQueue.index] === primaryFileId
        ? {
            position: playQueue.index + 1,
            total: playQueue.ids.length,
            onNext: () => playQueueStep(1),
            onPrev: () => playQueueStep(-1),
            onEnded: handleQueueEnded
          }
        : undefined,
    [playQueue, primaryFileId, playQueueStep, handleQueueEnded]
  );
  // ----------------------------------------------------------------------------

  const closeContextMenu = useCallback(() => {
    setContextMenu((prev) => ({ ...prev, open: false }));
  }, []);

  const requestDelete = useCallback(() => {
    const ids = [...selectedFileIds];
    if (ids.length === 0) return;
    const items = files.filter((f) => selectedFileIds.has(f.id));
    if (items.length === 0) return;
    setDeleteConfirm({ open: true, files: items });
  }, [selectedFileIds, files]);

  const performDelete = useCallback(async () => {
    const toDelete = deleteConfirm.files;
    setDeleteConfirm({ open: false, files: [] });
    for (const f of toDelete) {
      const r = await ipc.deleteFile(f.libraryId, f.id % LIB_ID_SPAN);
      if (!r.ok) {
        notifications.show({ color: 'red', title: 'Delete failed', message: r.error });
        break;
      }
    }
    clearSelection();
  }, [deleteConfirm.files, clearSelection]);

  const performDuplicate = useCallback(async () => {
    const items = files.filter((f) => selectedFileIds.has(f.id));
    if (items.length === 0) return;
    for (const f of items) {
      const r = await ipc.duplicateFile(f.libraryId, f.id % LIB_ID_SPAN);
      if (!r.ok) {
        notifications.show({ color: 'red', title: 'Duplicate failed', message: r.error });
        break;
      }
    }
  }, [files, selectedFileIds]);

  const filesAt = useCallback(
    (ids: number[]) => files.filter((f) => ids.includes(f.id)),
    [files]
  );

  const requestMove = useCallback(
    (toParentDir: string, fileIds: number[]) => {
      const draggedFiles = filesAt(fileIds);
      if (draggedFiles.length === 0) return;
      // Drag-onto-folder uses the folder tree of the active library, so the
      // drop only makes sense for files that live in that library. Drop the
      // rest silently rather than try to translate paths across libraries.
      const targetLib = draggedFiles[0].libraryId;
      const sameLib = draggedFiles.filter((f) => f.libraryId === targetLib);
      if (sameLib.length === 0) return;
      // Skip the confirm when the user drops into the folder the files
      // already live in.
      if (sameLib.every((f) => f.parentDir === toParentDir)) return;
      setMoveConfirm({ open: true, files: sameLib, toParentDir });
    },
    [filesAt]
  );

  const performMove = useCallback(async () => {
    const { files: toMove, toParentDir } = moveConfirm;
    setMoveConfirm({ open: false, files: [], toParentDir: '' });
    for (const f of toMove) {
      // Moves stay within the file's owning library — the drop target is a
      // folder path that's only meaningful relative to that library's root.
      const r = await ipc.moveFile(f.libraryId, f.id % LIB_ID_SPAN, toParentDir);
      if (!r.ok) {
        notifications.show({ color: 'red', title: 'Move failed', message: r.error });
        break;
      }
    }
  }, [moveConfirm]);

  const handleAdd = useCallback(async () => {
    const picked = await ipc.pickFolder();
    if (picked.canceled || !picked.path) return;
    const result = await ipc.addLibrary({ mountPath: picked.path });
    if (!result.ok) {
      notifications.show({ color: 'red', title: 'Add library failed', message: result.error });
      return;
    }
    notifications.show({
      color: 'green',
      title: 'Library added',
      message: `${result.library.name} — scanning…`
    });
    await refreshLibraries();
    setSelectedLibraryId(result.library.id);
  }, [refreshLibraries]);

  const handleRemove = useCallback(
    async (id: string) => {
      const result = await ipc.removeLibrary({ id });
      if (!result.ok) {
        notifications.show({ color: 'red', title: 'Remove failed', message: result.error });
        return;
      }
      await refreshLibraries();
    },
    [refreshLibraries]
  );

  const handleRemoveAndDeleteCache = useCallback(
    async (id: string) => {
      const result = await ipc.removeLibrary({ id, deleteCache: true });
      if (!result.ok) {
        notifications.show({ color: 'red', title: 'Delete cache failed', message: result.error });
        return;
      }
      notifications.show({
        color: 'green',
        title: 'Cache deleted',
        message: 'Library removed and cache cleared.'
      });
      await refreshLibraries();
    },
    [refreshLibraries]
  );

  const handleRename = useCallback(
    async (id: string, name: string) => {
      const result = await ipc.renameLibrary({ id, name });
      if (!result.ok) {
        notifications.show({ color: 'red', title: 'Rename failed', message: result.error });
        return;
      }
      await refreshLibraries();
    },
    [refreshLibraries]
  );

  const handleReveal = useCallback(async (id: string) => {
    const result = await ipc.revealLibrary(id);
    if (!result.ok) {
      notifications.show({ color: 'orange', title: 'Reveal failed', message: result.error });
    }
  }, []);

  const handleRescanLibrary = useCallback(async (id: string) => {
    const result = await ipc.rescan(id);
    if (!result.ok) {
      notifications.show({ color: 'orange', title: 'Rescan', message: result.error ?? 'failed' });
    }
  }, []);

  // Select a library again from scratch (reloads its tree, files and tags).
  const reselectLibrary = useCallback((id: string) => {
    setSelectedLibraryId(null);
    window.setTimeout(() => setSelectedLibraryId(id), 0);
  }, []);

  const handleReloadLibrary = useCallback(
    async (id: string) => {
      const r = await (window as any).gam?.reloadLibrary?.(id);
      if (!r || !r.ok) {
        notifications.show({
          color: 'orange',
          title: 'Reload failed',
          message: r?.error ?? 'Reload is not available (restart the app).'
        });
        return;
      }
      notifications.show({ color: 'green', title: 'Library reloaded', message: r.library?.name ?? '' });
      await refreshLibraries();
      librariesPanel.set(false);
      reselectLibrary(id);
    },
    [refreshLibraries, reselectLibrary]
  );

  const handleSetLibraryPath = useCallback(
    async (id: string) => {
      const r = await (window as any).gam?.setLibraryPath?.(id);
      if (!r) {
        notifications.show({
          color: 'orange',
          title: 'Set path failed',
          message: 'Not available (restart the app).'
        });
        return;
      }
      if (r.canceled) return;
      if (!r.ok) {
        notifications.show({ color: 'red', title: 'Set path failed', message: r.error });
        return;
      }
      notifications.show({
        color: 'green',
        title: 'Path updated',
        message: `${r.library?.name ?? 'Library'} â€” scanningâ€¦`
      });
      await refreshLibraries();
      librariesPanel.set(false);
      reselectLibrary(id);
    },
    [refreshLibraries, reselectLibrary]
  );

  const handleRescan = useCallback(async () => {
    if (!selectedLibraryId) return;
    const result = await ipc.rescan(selectedLibraryId);
    if (!result.ok) {
      notifications.show({ color: 'orange', title: 'Rescan', message: result.error ?? 'failed' });
    }
  }, [selectedLibraryId]);

  const handleCancelScan = useCallback(() => {
    if (!selectedLibraryId) return;
    void ipc.cancelScan(selectedLibraryId);
  }, [selectedLibraryId]);

  const handleCancelCacheRebuild = useCallback(() => {
    if (!selectedLibraryId) return;
    void ipc.cancelCacheRebuild(selectedLibraryId);
  }, [selectedLibraryId]);

  const handleRerenderThumb = useCallback(
    (fileId: number) => {
      const file =
        files.find((f) => f.id === primaryFileId && f.id % LIB_ID_SPAN === fileId) ??
        files.find((f) => f.id === fileId);
      if (!file) return;
      void ipc
        .rerenderThumb(file.libraryId, file.id % LIB_ID_SPAN)
        .then(() => scheduleThumbRecount());
    },
    [files, primaryFileId, scheduleThumbRecount]
  );

  // Folder-level actions from the FolderTree context menu. Route through the
  // real `ipc` client (window.gam) rather than a nonexistent
  // window.api — see the previous fix for revealFolder/rescanFolder/renameFolder.
  const handleRevealFolder = useCallback(
    (folderPath: string) => {
      if (!selectedLibraryId) return;
      void ipc.revealFolder(selectedLibraryId, folderPath).then((r) => {
        if (!r.ok) {
          notifications.show({ color: 'orange', title: 'Reveal failed', message: r.error });
        }
      });
    },
    [selectedLibraryId]
  );

  const handleRescanFolder = useCallback(
    (folderPath: string) => {
      if (!selectedLibraryId) return;
      void ipc.rescanFolder(selectedLibraryId, folderPath).then((r) => {
        if (!r.ok) {
          notifications.show({ color: 'orange', title: 'Rescan', message: r.error ?? 'failed' });
        }
      });
    },
    [selectedLibraryId]
  );

  const handleZipFolder = useCallback(
    (folderPath: string) => {
      if (!selectedLibraryId) return;
      const jobId = `zip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const name = folderPath.split('/').pop() ?? folderPath;
      notifications.show({
        id: jobId,
        loading: true,
        title: 'Zipping folder...',
        message: (
          <Group justify="space-between" wrap="nowrap" gap="md">
            <Text size="sm" c="dimmed" truncate style={{ minWidth: 0 }}>
              {name}
            </Text>
            <UnstyledButton onClick={() => void ipc.cancelZipFolder(jobId)} aria-label="Cancel zip">
              <Text size="sm" fw={600} c="red.4">
                Cancel
              </Text>
            </UnstyledButton>
          </Group>
        ),
        autoClose: false,
        withCloseButton: false
      });
      void ipc
        .zipFolderToDesktop(selectedLibraryId, folderPath, jobId)
        .then((r) => {
          if (!r.ok) {
            if (r.canceled) {
              notifications.update({
                id: jobId,
                loading: false,
                color: 'gray',
                title: 'Zip canceled',
                message: name,
                autoClose: 2500,
                withCloseButton: true
              });
              return;
            }
            notifications.update({
              id: jobId,
              loading: false,
              color: 'red',
              title: 'Zip failed',
              message: r.error,
              autoClose: 6000,
              withCloseButton: true
            });
            return;
          }
          notifications.update({
            id: jobId,
            loading: false,
            color: 'green',
            title: 'Folder zipped',
            message: `${r.fileCount} file${r.fileCount === 1 ? '' : 's'} -> ${r.path}`,
            autoClose: 5000,
            withCloseButton: true
          });
        })
        .catch((err: unknown) => {
          notifications.update({
            id: jobId,
            loading: false,
            color: 'red',
            title: 'Zip failed',
            message: (err as Error).message,
            autoClose: 6000,
            withCloseButton: true
          });
        });
    },
    [selectedLibraryId]
  );
  const openFolderInfo = useCallback((path: string, name: string) => {
    setFolderInfo({ open: true, path, name });
  }, []);

  const handleRenameFolder = useCallback((folderPath: string) => {
    // Opens FolderRenameModal (rendered below) instead of window.prompt(),
    // which Electron doesn't implement (it returns null with no dialog).
    const currentName = folderPath.split('/').pop() ?? folderPath;
    setFolderRenameModal({ open: true, folderPath, currentName });
  }, []);

  const confirmFolderRename = useCallback(
    (newName: string) => {
      if (!selectedLibraryId) {
        setFolderRenameModal({ open: false, folderPath: '', currentName: '' });
        return;
      }
      const { folderPath } = folderRenameModal;
      if (folderPath.startsWith('vf:')) {
        // Container folder: "vf:<containerId>:<folderId>"
        const [, cid, fid] = folderPath.split(':');
        setFolderRenameModal({ open: false, folderPath: '', currentName: '' });
        void ipc
          .renameContainerFolder(selectedLibraryId, Number(cid), Number(fid), newName)
          .catch((err: unknown) => {
            notifications.show({
              color: 'red',
              title: 'Rename failed',
              message: (err as Error).message
            });
          });
        return;
      }
      setFolderRenameModal({ open: false, folderPath: '', currentName: '' });
      void ipc.renameFolder({ libraryId: selectedLibraryId, folderPath, newName }).then((r) => {
        if (!r.ok) {
          notifications.show({ color: 'red', title: 'Rename failed', message: r.error });
          return;
        }
        // If the renamed folder was the active selection, follow it to its
        // new path so the grid doesn't silently point at a path that no
        // longer exists.
        setSelectedFolderPath((prev) => (prev === folderPath ? r.newFolderPath : prev));
      });
    },
    [selectedLibraryId, folderRenameModal]
  );

  // Bulk handlers — wired into the metadata pane's bulk mode.
  const selectedIdsArray = useMemo(() => [...selectedFileIds], [selectedFileIds]);

  // --- Virtual folders inside containers --------------------------------------
  const selectContainerFolder = useCallback(
    (containerId: number, folderId: number | null) => {
      selectCollection(containerId);
      setSelectedContainerFolderId(folderId);
    },
    [selectCollection]
  );

  const openVirtualFolderRename = useCallback(
    (containerId: number, folderId: number, currentName: string) => {
      setFolderRenameModal({ open: true, folderPath: `vf:${containerId}:${folderId}`, currentName });
    },
    []
  );

  // Rename from the grid (F2 / slow click): real folder or container folder.
  const handleGridRenameFolder = useCallback(
    (path: string) => {
      if (selectedCollectionId == null) {
        handleRenameFolder(path);
        return;
      }
      const f = containerFolders.find((x) => String(x.id) === path);
      if (f) openVirtualFolderRename(selectedCollectionId, f.id, f.name);
    },
    [selectedCollectionId, containerFolders, handleRenameFolder, openVirtualFolderRename]
  );

  const handleNewContainerFolder = useCallback(
    async (containerId: number, parentFolderId: number | null) => {
      if (!selectedLibraryId) return;
      try {
        const f = await ipc.createContainerFolder(selectedLibraryId, containerId, parentFolderId, 'New folder');
        if (f) openVirtualFolderRename(containerId, f.id, f.name);
      } catch (err) {
        notifications.show({ color: 'red', title: 'New folder failed', message: (err as Error).message });
      }
    },
    [selectedLibraryId, openVirtualFolderRename]
  );

  const handleDeleteContainerFolder = useCallback(
    async (containerId: number, folderId: number) => {
      if (!selectedLibraryId) return;
      try {
        await ipc.deleteContainerFolder(selectedLibraryId, containerId, folderId);
        if (selectedCollectionId === containerId) setSelectedContainerFolderId(null);
        notifications.show({
          color: 'gray',
          title: 'Folder deleted',
          message: 'Files that were inside went back up one level.',
          autoClose: 3000
        });
      } catch (err) {
        notifications.show({ color: 'red', title: 'Delete failed', message: (err as Error).message });
      }
    },
    [selectedLibraryId, selectedCollectionId]
  );

  // Ask first, then delete (the dialog is rendered near the other modals).
  const requestDeleteContainerFolder = useCallback(
    (containerId: number, folderId: number) => {
      const name = containerFolders.find((f) => f.id === folderId)?.name ?? 'this folder';
      setFolderDeleteConfirm({ open: true, containerId, folderId, name });
    },
    [containerFolders]
  );

  // Cut / paste: select files in a container, Ctrl+X, open a folder, Ctrl+V.
  const cutRef = useRef<{
    containerId: number;
    items: { libraryId: string; relPath: string }[];
  } | null>(null);

  const handleCutFiles = useCallback(() => {
    if (selectedCollectionId == null) return;
    const items = selectedFilesRef.current.map((f) => ({ libraryId: f.libraryId, relPath: f.relPath }));
    if (items.length === 0) return;
    cutRef.current = { containerId: selectedCollectionId, items };
    setCanPaste(true);
    notifications.show({
      color: 'indigo',
      title: 'Cut',
      message: `${items.length} file${items.length === 1 ? '' : 's'}. Open a folder and press Ctrl+V (or right-click, Paste here).`,
      autoClose: 3500
    });
  }, [selectedCollectionId]);

  const handlePasteFiles = useCallback(async () => {
    const cut = cutRef.current;
    if (!cut || !selectedLibraryId || selectedCollectionId == null) return;
    if (cut.containerId !== selectedCollectionId) {
      notifications.show({
        color: 'orange',
        title: 'Paste',
        message: 'The files were cut in another container. Open that container to paste them.'
      });
      return;
    }
    try {
      const moved = await ipc.moveContainerItems(
        selectedLibraryId,
        cut.containerId,
        cut.items,
        selectedContainerFolderId
      );
      cutRef.current = null;
      setCanPaste(false);
      notifications.show({
        color: 'green',
        title: 'Moved',
        message: `${moved} file${moved === 1 ? '' : 's'} moved here.`,
        autoClose: 2500
      });
    } catch (err) {
      notifications.show({ color: 'red', title: 'Paste failed', message: (err as Error).message });
    }
  }, [selectedLibraryId, selectedCollectionId, selectedContainerFolderId]);
  // ----------------------------------------------------------------------------

  // --- Real containers (real folders on disk) --------------------------------
  const countOf = (v: any): number => (Array.isArray(v) ? v.length : Number(v) || 0);

  const handleCreateContainer = useCallback(
    async (name: string) => {
      const r = await (window as any).gam?.rcCreate?.(name);
      if (!r || !r.ok) {
        notifications.show({
          color: 'red',
          title: 'New container failed',
          message: r?.error ?? 'Not available (restart the app).'
        });
        return;
      }
      await refreshLibraries();
      setSelectedLibraryId(r.library.id);
    },
    [refreshLibraries]
  );

  // Ctrl+X / Ctrl+C: remember the selected models (in memory, not the system clipboard).
  const handleClipSet = useCallback((mode: 'move' | 'copy') => {
    const items = selectedFilesRef.current.map((f) => ({
      libraryId: f.libraryId,
      fileId: f.id % LIB_ID_SPAN
    }));
    if (items.length === 0) return;
    clipRef.current = { mode, items };
    setCanPasteReal(true);
    notifications.show({
      color: 'indigo',
      title: mode === 'move' ? 'Cut' : 'Copied',
      message: `${items.length} file${items.length === 1 ? '' : 's'}. Open a folder of a real container and press Ctrl+V.`,
      autoClose: 3500
    });
  }, []);

  // Ctrl+V: place the remembered models into the open folder of a real container.
  const handleClipPaste = useCallback(async () => {
    const clip = clipRef.current;
    if (!clip || !selectedLibraryId) return;
    if (!realIds.has(selectedLibraryId)) {
      notifications.show({
        color: 'orange',
        title: 'Paste',
        message: 'Paste works inside real containers. Open one in the Containers panel first.'
      });
      return;
    }
    if (viewScope !== 'normal') {
      notifications.show({
        color: 'orange',
        title: 'Paste',
        message: 'Open a normal folder first. "Show all files" has no folder to paste into.'
      });
      return;
    }
    const r = await (window as any).gam?.rcPlace?.({
      mode: clip.mode,
      items: clip.items,
      destLibraryId: selectedLibraryId,
      destSubDir: selectedFolderPath
    });
    if (!r || !r.ok) {
      notifications.show({ color: 'red', title: 'Paste failed', message: r?.error ?? 'Not available (restart the app).' });
      return;
    }
    if (clip.mode === 'move') {
      clipRef.current = null;
      setCanPasteReal(false);
      clearSelection();
    }
    const sk = countOf(r.skipped);
    notifications.show({
      color: 'green',
      title: clip.mode === 'move' ? 'Moved' : 'Copied',
      message: `${countOf(r.count)} file${countOf(r.count) === 1 ? '' : 's'} placed here${sk > 0 ? `, ${sk} skipped` : ''}. Ctrl+Z undoes it.`,
      autoClose: 4000
    });
  }, [selectedLibraryId, realIds, viewScope, selectedFolderPath, clearSelection]);

  // Drop on a folder tile / tree row / real container row.
  const handleDropOnFolder = useCallback(
    async (
      target: { path: string; libraryId: string | null },
      payload: { files: FileRecord[]; folders: string[] }
    ) => {
      // Inside a container: the folder tile's path is the virtual folder id ('' = container top).
      if (selectedCollectionId != null && selectedLibraryId && /^\d*$/.test(target.path)) {
        if (payload.folders.length > 0) {
          notifications.show({
            color: 'orange',
            title: 'Move folders',
            message: 'Moving folders inside containers is not supported yet.'
          });
        }
        if (payload.files.length === 0) return;
        try {
          const movedHere = await ipc.moveContainerItems(
            selectedLibraryId,
            selectedCollectionId,
            payload.files.map((f) => ({ libraryId: f.libraryId, relPath: f.relPath })),
            target.path === '' ? null : Number(target.path)
          );
          clearSelection();
          notifications.show({
            color: 'green',
            title: 'Moved',
            message: `${movedHere} file${movedHere === 1 ? '' : 's'} moved.`,
            autoClose: 3000
          });
        } catch (err) {
          notifications.show({ color: 'red', title: 'Move failed', message: (err as Error).message });
        }
        return;
      }
      const destLib = target.libraryId ?? selectedLibraryId;
      if (!destLib || !selectedLibraryId) return;
      if (!realIds.has(destLib)) {
        // Normal library: move right away (no confirm), one file at a time.
        if (payload.folders.length > 0) {
          notifications.show({
            color: 'orange',
            title: 'Move folders',
            message: 'Moving folders works inside real containers only.'
          });
        }
        const toMove = payload.files.filter((f) => f.libraryId === destLib && f.parentDir !== target.path);
        let n = 0;
        for (const f of toMove) {
          const r = await ipc.moveFile(f.libraryId, f.id % LIB_ID_SPAN, target.path);
          if (!r.ok) {
            notifications.show({ color: 'red', title: 'Move failed', message: r.error });
            break;
          }
          n++;
        }
        if (n > 0) {
          clearSelection();
          notifications.show({
            color: 'green',
            title: 'Moved',
            message: `${n} file${n === 1 ? '' : 's'} moved.`,
            autoClose: 3000
          });
        }
        return;
      }
      const gam = (window as any).gam;
      let moved = 0;
      // Never offer dropping a folder into itself or one of its own subfolders.
      payload = {
        ...payload,
        folders: payload.folders.filter(
          (p) =>
            !(
              destLib === selectedLibraryId &&
              (target.path === p || target.path.startsWith(p + '/'))
            )
        )
      };
      if (payload.files.length === 0 && payload.folders.length === 0) return;
      const crossLib =
        payload.files.some((f) => f.libraryId !== destLib) ||
        (payload.folders.length > 0 && selectedLibraryId !== destLib);
      if (payload.files.length > 0) {
        const r = await gam?.rcPlace?.({
          mode: 'move',
          items: payload.files.map((f) => ({ libraryId: f.libraryId, fileId: f.id % LIB_ID_SPAN })),
          destLibraryId: destLib,
          destSubDir: target.path
        });
        if (!r || !r.ok) {
          notifications.show({ color: 'red', title: 'Move failed', message: r?.error ?? 'Not available (restart the app).' });
          return;
        }
        moved += countOf(r.count);
      }
      if (payload.folders.length > 0) {
        const r = await gam?.rcMoveFolders?.({
          srcLibraryId: selectedLibraryId,
          folders: payload.folders,
          destLibraryId: destLib,
          destSubDir: target.path
        });
        if (!r || !r.ok) {
          notifications.show({ color: 'red', title: 'Move failed', message: r?.error ?? 'Not available (restart the app).' });
          return;
        }
        moved += countOf(r.count);
      }
      clearSelection();
      notifications.show({
        color: 'green',
        title: 'Moved',
        message: `${moved} item${moved === 1 ? '' : 's'} moved. Ctrl+Z undoes it.${crossLib ? ' Ratings and tags of moved files are lost.' : ''}`,
        autoClose: 4000
      });
    },
    [selectedLibraryId, selectedCollectionId, realIds, clearSelection]
  );
  // ----------------------------------------------------------------------------

  // Right-click > New folder: open the dialog first. Nothing is created until "Create".
  const handleNewFolder = useCallback(() => {
    if (!selectedLibraryId) return;
    if (selectedCollectionId == null && viewScope !== 'normal') {
      notifications.show({
        color: 'orange',
        title: 'New folder',
        message: 'Open a normal folder first. "Show all files" has no folder to create in.'
      });
      return;
    }
    setNewFolderOpen(true);
  }, [selectedLibraryId, selectedCollectionId, viewScope]);

  // The dialog's "Create" button.
  const createFolderNamed = useCallback(
    async (name: string) => {
      if (!selectedLibraryId) return;
      if (selectedCollectionId != null) {
        try {
          const f = await ipc.createContainerFolder(
            selectedLibraryId,
            selectedCollectionId,
            selectedContainerFolderId,
            name
          );
          if (f) setNewFolderSelect({ path: String(f.id), n: Date.now() });
        } catch (err) {
          notifications.show({ color: 'red', title: 'New folder failed', message: (err as Error).message });
        }
        return;
      }
      const r = await ipc.createFolder(selectedLibraryId, selectedFolderPath);
      if (!r.ok) {
        notifications.show({ color: 'red', title: 'New folder failed', message: r.error });
        return;
      }
      if (name === r.newFolderPath.split('/').pop()) {
        setNewFolderSelect({ path: r.newFolderPath, n: Date.now() });
        return;
      }
      const rr = await ipc.renameFolder({
        libraryId: selectedLibraryId,
        folderPath: r.newFolderPath,
        newName: name
      });
      if (!rr.ok) {
        notifications.show({ color: 'red', title: 'Rename failed', message: rr.error });
        return;
      }
      setNewFolderSelect({ path: rr.newFolderPath, n: Date.now() });
    },
    [selectedLibraryId, selectedCollectionId, selectedContainerFolderId, selectedFolderPath]
  );

  // Ctrl+Shift+N (Explorer style): no dialog. Make "New folder" right away and highlight it;
  // F2 or a slow second click on the tile renames it.
  const createFolderQuick = useCallback(async () => {
    if (!selectedLibraryId) return;
    if (selectedCollectionId != null) {
      try {
        const f = await ipc.createContainerFolder(
          selectedLibraryId,
          selectedCollectionId,
          selectedContainerFolderId,
          'New folder'
        );
        if (f) {
          clearSelection();
          setNewFolderSelect({ path: String(f.id), n: Date.now() });
        }
      } catch (err) {
        notifications.show({ color: 'red', title: 'New folder failed', message: (err as Error).message });
      }
      return;
    }
    if (viewScope !== 'normal') {
      notifications.show({
        color: 'orange',
        title: 'New folder',
        message: 'Open a normal folder first. "Show all files" has no folder to create in.'
      });
      return;
    }
    const r = await ipc.createFolder(selectedLibraryId, selectedFolderPath);
    if (!r.ok) {
      notifications.show({ color: 'red', title: 'New folder failed', message: r.error });
      return;
    }
    clearSelection();
    setNewFolderSelect({ path: r.newFolderPath, n: Date.now() });
  }, [selectedLibraryId, selectedCollectionId, selectedContainerFolderId, viewScope, selectedFolderPath, clearSelection]);

  const handleBulkAddTag = useCallback(
    async (tagName: string) => {
      if (!selectedLibraryId || selectedIdsArray.length === 0) return;
      for (const [lid, ids] of groupLocalIds(selectedFilesRef.current)) {
        await ipc.addTagToFiles(lid, ids, tagName);
      }
    },
    [selectedLibraryId, selectedIdsArray]
  );

  const handleBulkRemoveTag = useCallback(
    async (tagId: number) => {
      if (!selectedLibraryId || selectedIdsArray.length === 0) return;
      // Tag ids belong to one library, so only files of the current library are touched.
      await ipc.removeTagFromFiles(
        selectedLibraryId,
        groupLocalIds(selectedFilesRef.current).get(selectedLibraryId) ?? [],
        tagId
      );
    },
    [selectedLibraryId, selectedIdsArray]
  );

  const handleBulkSetOrientation = useCallback(
    async (orientation: FileOrientation | null) => {
      if (!selectedLibraryId || selectedIdsArray.length === 0) return;
      for (const [lid, ids] of groupLocalIds(selectedFilesRef.current)) {
        await ipc.setFileOrientations(lid, ids, orientation);
      }
    },
    [selectedLibraryId, selectedIdsArray]
  );

  const handleBulkRerender = useCallback(async () => {
    if (!selectedLibraryId || selectedIdsArray.length === 0) return;
    for (const [lid, ids] of groupLocalIds(selectedFilesRef.current)) {
      await ipc.rerenderThumbs(lid, ids);
    }
    scheduleThumbRecount();
  }, [selectedLibraryId, selectedIdsArray, scheduleThumbRecount]);

  // Rating/label apply to the single-file primary too — both panels route
  // through these same handlers, so there's one code path for tile/menu/panel
  // sources.
  const handleBulkSetRating = useCallback(
    async (rating: number) => {
      if (!selectedLibraryId || selectedIdsArray.length === 0) return;
      for (const [lid, ids] of groupLocalIds(selectedFilesRef.current)) {
        await ipc.setFileRatings(lid, ids, rating);
      }
    },
    [selectedLibraryId, selectedIdsArray]
  );

  const handleBulkSetColorLabel = useCallback(
    async (label: ColorLabel | null) => {
      if (!selectedLibraryId || selectedIdsArray.length === 0) return;
      for (const [lid, ids] of groupLocalIds(selectedFilesRef.current)) {
        await ipc.setFileColorLabels(lid, ids, label);
      }
    },
    [selectedLibraryId, selectedIdsArray]
  );

  // Global keyboard shortcuts. The input-focus guard prevents number keys
  // from re-rating files while the user is typing in search, tag input, or
  // any modal. We treat the renderer as a keyboard-driven triage surface:
  //   0..5  — set rating on the current selection
  //   Cmd/Ctrl+0     — clear color label
  //   Cmd/Ctrl+1..5  — set red/yellow/green/blue/purple
  //   ArrowLeft/Right — move primary selection one tile
  //   Shift+Arrow   — extend selection
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Ignore when the user is typing into an input, textarea, contenteditable,
      // or any element that hosts focus in a modal/menu.
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        )
          return;
      }
      if (miniModeRef.current) return;
      if (!selectedLibraryId) return;

      // Do not react to shortcuts while a dialog is open.
      if (target && target.closest('[role="dialog"]')) return;

      // Alt+Left / Alt+Right / Alt+Up = back / forward / up (like Explorer)
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          goBack();
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          goForward();
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          goUp();
          return;
        }
      }

      // Color labels — modifier + 1..5 = red..purple, modifier + 0 = clear.
      const mod = e.metaKey || e.ctrlKey;
      // Ctrl+Shift+N = new folder in the folder you are in (like Explorer).
      if (matchesAction(e, 'folder.new')) {
        e.preventDefault();
        void createFolderQuick();
        return;
      }
      // Ctrl+X / Ctrl+V inside a container: move files between its folders.
      if (selectedCollectionId != null && matchesAction(e, 'file.cut')) {
        if (selectedFileIds.size === 0) return;
        e.preventDefault();
        handleCutFiles();
        return;
      }
      if (selectedCollectionId != null && matchesAction(e, 'file.paste')) {
        e.preventDefault();
        void handlePasteFiles();
        return;
      }
      // Models in normal / real-container views: in-memory clipboard.
      if (selectedCollectionId == null && matchesAction(e, 'file.cut')) {
        if (selectedFileIds.size === 0) return;
        e.preventDefault();
        handleClipSet('move');
        return;
      }
      if (selectedCollectionId == null && matchesAction(e, 'file.copy')) {
        if (selectedFileIds.size === 0) return;
        if (window.getSelection()?.toString()) return;
        e.preventDefault();
        handleClipSet('copy');
        return;
      }
      if (selectedCollectionId == null && matchesAction(e, 'file.paste')) {
        if (!clipRef.current) return;
        e.preventDefault();
        void handleClipPaste();
        return;
      }
      if (matchesAction(e, 'label.clear')) {
        e.preventDefault();
        void handleBulkSetColorLabel(null);
        return;
      }
      for (let i = 0; i < COLOR_LABELS.length && i < 5; i++) {
        if (matchesAction(e, ('label.' + (i + 1)) as ActionId)) {
          e.preventDefault();
          void handleBulkSetColorLabel(COLOR_LABELS[i]);
          return;
        }
      }

      // Ratings — plain number keys 0..5
      for (let n = 0; n <= 5; n++) {
        if (matchesAction(e, ('rate.' + n) as ActionId)) {
          if (selectedFileIds.size === 0) return;
          e.preventDefault();
          void handleBulkSetRating(n);
          return;
        }
      }

      // Delete / Backspace → trash the selection (with confirm).
      // Backspace = Back (like Explorer). Only the Delete key trashes files.
      if (e.key === 'Backspace' && !mod) {
        e.preventDefault();
        goBack();
        return;
      }
      if (e.key === 'Delete' && !mod) {
        if (selectedFileIds.size === 0) return;
        e.preventDefault();
        requestDelete();
        return;
      }

      // Cmd/Ctrl+D → duplicate selection.
      if (matchesAction(e, 'file.duplicate')) {
        if (selectedFileIds.size === 0) return;
        e.preventDefault();
        void performDuplicate();
        return;
      }

      // Space → toggle fullscreen preview for the primary file.
      if (e.key === ' ' && !mod && !e.shiftKey && !e.altKey) {
        if (primaryFileId == null) return;
        e.preventDefault();
        setFullscreenOpen((v) => !v);
        return;
      }

      // Enter = play the selected audio files as a playlist (2+ audio files selected).
      if (e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey) {
        const audioPicked = files.filter(
          (f) => selectedFileIds.has(f.id) && isAudioExtension(f.ext.replace(/^\./, '').toLowerCase())
        );
        if (audioPicked.length >= 2) {
          e.preventDefault();
          playSelectionAsPlaylist();
          return;
        }
      }

      // Enter = open the selected file (double-click mode).
      if (e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey && openOnDouble) {
        if (selectedFileIds.size === 1 && primaryFileId != null) {
          e.preventDefault();
          openFile(primaryFileId);
          return;
        }
      }

      // Arrow nav (left/right linearly through the visible files array)
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (files.length === 0) return;
        const idx = primaryFileId != null ? files.findIndex((f) => f.id === primaryFileId) : -1;
        const nextIdx =
          idx < 0
            ? 0
            : e.key === 'ArrowRight'
              ? Math.min(files.length - 1, idx + 1)
              : Math.max(0, idx - 1);
        const nextFile = files[nextIdx];
        if (!nextFile) return;
        e.preventDefault();
        handleTileClick(nextFile.id, {
          shift: e.shiftKey,
          meta: false,
          ctrl: false
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedLibraryId,
    selectedFileIds,
    files,
    primaryFileId,
    handleBulkSetRating,
    handleBulkSetColorLabel,
    handleTileClick,
    openOnDouble,
    openFile,
    requestDelete,
    performDuplicate,
    createFolderQuick,
    selectedCollectionId,
    handleCutFiles,
    handlePasteFiles,
    handleClipSet,
    handleClipPaste,
    goBack,
    goForward,
    goUp,
    playSelectionAsPlaylist
  ]);

  const handleAddToCollection = useCallback(
    async (collectionId: number, fileIds: number[]) => {
      if (!selectedLibraryId) return;
      const want = new Set(fileIds);
      const picked = selectedFilesRef.current.filter((f) => want.has(f.id));
      if (picked.length === 0) {
        await ipc.addFilesToCollection(selectedLibraryId, collectionId, fileIds);
        return;
      }
      for (const [lid, ids] of groupLocalIds(picked)) {
        await ipc.addFilesToCollection(lid, collectionId, ids);
      }
    },
    [selectedLibraryId]
  );

  const handleRemoveFromCollection = useCallback(
    async (collectionId: number, fileIds: number[]) => {
      if (!selectedLibraryId) return;
      const want = new Set(fileIds);
      const picked = selectedFilesRef.current.filter((f) => want.has(f.id));
      if (picked.length === 0) {
        await ipc.removeFilesFromCollection(selectedLibraryId, collectionId, fileIds);
        return;
      }
      for (const [lid, ids] of groupLocalIds(picked)) {
        await ipc.removeFilesFromCollection(lid, collectionId, ids);
      }
    },
    [selectedLibraryId]
  );

  const handleCreateCollection = useCallback(
    async (name: string) => {
      if (!selectedLibraryId) return null;
      try {
        return await ipc.createCollection(selectedLibraryId, name);
      } catch (err) {
        notifications.show({
          color: 'red',
          title: 'Create collection failed',
          message: (err as Error).message
        });
        return null;
      }
    },
    [selectedLibraryId]
  );

  const handleRenameCollection = useCallback(
    async (id: number, name: string) => {
      if (!selectedLibraryId) return;
      try {
        await ipc.renameCollection(selectedLibraryId, id, name);
      } catch (err) {
        notifications.show({
          color: 'red',
          title: 'Rename collection failed',
          message: (err as Error).message
        });
      }
    },
    [selectedLibraryId]
  );

  const handleExportCollectionZip = useCallback(
    async (id: number) => {
      if (!selectedLibraryId) return;
      const r = await ipc.exportCollectionZip(selectedLibraryId, id);
      if (!r.ok) {
        notifications.show({ color: 'red', title: 'Export failed', message: r.error });
      } else if (!r.canceled) {
        notifications.show({
          color: 'green',
          title: 'Collection exported',
          message: `${r.fileCount} file${r.fileCount === 1 ? '' : 's'} → ${r.path}`
        });
      }
    },
    [selectedLibraryId]
  );

  const handleExportCollectionContactSheet = useCallback(
    async (id: number) => {
      if (!selectedLibraryId) return;
      // Fetch the collection's file ids via the regular query path — no new
      // IPC needed and it respects smart-collection rules too.
      const collectionFiles = await ipc.queryFiles({
        libraryId: selectedLibraryId,
        collectionId: id,
        limit: 5000
      });
      if (collectionFiles.length === 0) {
        notifications.show({
          color: 'orange',
          title: 'Contact sheet',
          message: 'Collection is empty.'
        });
        return;
      }
      const r = await ipc.exportContactSheet(
        selectedLibraryId,
        collectionFiles.map((f) => f.id)
      );
      if (!r.ok) {
        notifications.show({ color: 'red', title: 'Export failed', message: r.error });
      } else if (!r.canceled) {
        notifications.show({
          color: 'green',
          title: 'Contact sheet saved',
          message: r.path
        });
      }
    },
    [selectedLibraryId]
  );

  const handleDeleteCollection = useCallback(
    async (id: number) => {
      if (!selectedLibraryId) return;
      await ipc.deleteCollection(selectedLibraryId, id);
      if (selectedCollectionId === id) setSelectedCollectionId(null);
    },
    [selectedLibraryId, selectedCollectionId]
  );

  const handleToggleExtension = useCallback((ext: SupportedExtension) => {
    setSelectedExtensions((prev) => {
      const next = new Set(prev);
      if (next.has(ext)) next.delete(ext);
      else next.add(ext);
      return next;
    });
  }, []);

    const handleSetExtensions = useCallback(
    (exts: SupportedExtension[], selected: boolean) => {
      setSelectedExtensions((prev) => {
        const next = new Set(prev);
        for (const e of exts) {
          if (selected) next.add(e);
          else next.delete(e);
        }
        return next;
      });
    },
    []
  );

  // Duplicate-group bulk select: within each content-hash group, keep the
  // first file (as ordered by the current query) and select all the rest, so
  // the user can review then delete the redundant copies via the normal flow.
  const selectDuplicatesToTrim = useCallback(() => {
    const seen = new Set<string>();
    const toSelect = new Set<number>();
    for (const f of files) {
      const hash = f.contentSha256;
      if (!hash) continue;
      if (seen.has(hash)) toSelect.add(f.id);
      else seen.add(hash);
    }
    if (toSelect.size === 0) {
      notifications.show({
        color: 'gray',
        title: 'No extra copies',
        message: 'Each duplicate group already has just one file selectable to keep.'
      });
      return;
    }
    setSelectedFileIds(toSelect);
    setPrimaryFileId([...toSelect][0] ?? null);
    selectionAnchorRef.current = null;
  }, [files]);

  const handleToggleTag = useCallback((tagId: number) => {
    setSelectedTagIds((prev) => {
      const next = new Set(prev);
      if (next.has(tagId)) next.delete(tagId);
      else next.add(tagId);
      return next;
    });
  }, []);

  const handleDeleteTag = useCallback(
    async (tagId: number) => {
      if (!selectedLibraryId) return;
      await ipc.deleteTag(selectedLibraryId, tagId);
      setSelectedTagIds((prev) => {
        const next = new Set(prev);
        next.delete(tagId);
        return next;
      });
    },
    [selectedLibraryId]
  );

  const printBeds = prefs?.printBeds ?? [];
  const activeBed = selectedBedId ? printBeds.find((b) => b.id === selectedBedId) ?? null : null;

  // Client-side bed filter — runs after the DB query because bed dimensions
  // come from prefs (not the DB) and the bounding box lives in metadata_json.
  const displayedFiles = useMemo(() => {
    if (!activeBed) return files;
    return files.filter((f) => {
      const meta = parseMeta(f.metadataJson);
      return modelFitsSpecificBed(meta, activeBed);
    });
  }, [files, activeBed]);

  const selectedLibrary = libraries.find((l) => l.id === selectedLibraryId) ?? null;
  const selectedCollection =
    selectedCollectionId != null
      ? collections.find((c) => c.id === selectedCollectionId) ?? null
      : null;
  const primaryFile = useMemo(
    () => {
      const f = files.find((x) => x.id === primaryFileId);
      return f ? decodeFileRecord(f) : null;
    },
    [files, primaryFileId]
  );
  const selectedFiles = useMemo(
    () => files.filter((f) => selectedFileIds.has(f.id)).map(decodeFileRecord),
    [files, selectedFileIds]
  );

  selectedFilesRef.current = selectedFiles;

  // Right-click menu of a container (virtual) folder tile in the grid.
  const [vfMenu, setVfMenu] = useState({ opened: false, x: 0, y: 0, id: 0, name: '' });
  const [folderMenu, setFolderMenu] = useState<FolderMenuState>({
    opened: false,
    x: 0,
    y: 0,
    path: '',
    name: ''
  });
  const currentFolderNode = useMemo(
    () => findFolderNode(folderTree, selectedFolderPath),
    [folderTree, selectedFolderPath]
  );
  const parentFolderPath = selectedFolderPath.includes('/')
    ? selectedFolderPath.slice(0, selectedFolderPath.lastIndexOf('/'))
    : '';
  const showFolders =
    !!selectedLibrary?.online &&
    viewScope === 'normal' &&
    selectedCollectionId == null &&
    !filterActive;
  const hasSubfolders = (currentFolderNode?.children.length ?? 0) > 0;
  // Folders shown as big tiles inside the grid (grid view only; list view keeps the strip).
  const gridFolders = useMemo(() => {
    if (!showFolders) return undefined;
    return [...(currentFolderNode?.children ?? [])].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [showFolders, currentFolderNode]);
  // Virtual folders of the open container, shown as folder tiles in the grid.
  const containerGridFolders = useMemo(() => {
    if (selectedCollectionId == null) return undefined;
    return containerFolders
      .filter((f) => (f.parentId ?? null) === selectedContainerFolderId)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
      .map(
        (f): FolderTreeNode => ({
          path: String(f.id),
          name: f.name,
          immediateFileCount: f.fileCount,
          recursiveFileCount: f.totalCount,
          children: []
        })
      );
  }, [selectedCollectionId, containerFolders, selectedContainerFolderId]);
  // Kept for a future drag-to-move onto folder tiles (the old tree used it).
  void requestMove;
  const leftSidebar = (
    <Stack
      gap={0}
      h="100%"
      style={{}}
    >
      {/* Top fixed: Libraries → "Show all" → Collections. These never get
          pushed by the folder tree expanding/collapsing because they sit
          above it in the flex column. */}
      <Stack gap="sm" style={{ padding: 8, flexShrink: 0 }}>
        {selectedLibrary && (
          <ShowAllInLibraryLink
            folderName={selectedFolderPath ? (selectedFolderPath.split('/').pop() ?? selectedFolderPath) : selectedLibrary.name}
            active={viewScope === 'tree'}
            onClick={selectAllInCurrentLibrary}
          />
        )}
      </Stack>

      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {selectedLibrary ? (
          <FolderTreePane
            root={folderTree}
            rootLabel={selectedLibrary.name}
            selectedPath={
              selectedCollectionId != null ? null : selectedFolderPath
            }
            onSelect={selectFolder}
            isFavorite={isFavoriteFolder}
            onToggleFavorite={toggleFavoriteFolder}
            onRename={handleRenameFolder}
            onReveal={handleRevealFolder}
            onRescan={handleRescanFolder}
            onZip={handleZipFolder}
            onInfo={openFolderInfo}
            onDropOnFolder={handleDropOnFolder}
          />
        ) : (
          <Text size="sm" c="dimmed" p="md">
            No library yet. Click Libraries (top left) to add one.
          </Text>
        )}
      </div>

      {/* Pinned bottom: Favorites/Recent (expanded by default) and
          Triage/Tags (collapsed by default). All collapsible so power users
          can free up vertical space when they don't need them. */}
      {selectedLibrary && (
        <div
          className={GLASS_CLASS}
          style={{
            flexShrink: 0,
            margin: 8,
            padding: 8,
            maxHeight: '70%',
            overflowY: 'auto',
            scrollbarWidth: 'none'
          }}
        >
          <Stack gap="xs">
            <CollapsibleSection title="Containers">
              <ContainersPanel
                libraryId={selectedLibraryId}
                collections={collections}
                selectedCollectionId={selectedCollectionId}
                onSelect={selectCollection}
                onCreate={(name) => void handleCreateContainer(name)}
                realContainers={libraries
                  .filter((l) => realIds.has(l.id))
                  .map((l) => ({ id: l.id, name: l.name }))}
                selectedRealId={selectedCollectionId == null ? selectedLibraryId : null}
                onOpenReal={(id) => (id === selectedLibraryId ? selectFolder('') : setSelectedLibraryId(id))}
                onRename={(id, name) => void handleRenameCollection(id, name)}
                onDelete={(id) => void handleDeleteCollection(id)}
                onExportZip={(id) => void handleExportCollectionZip(id)}
                onExportContactSheet={(id) => void handleExportCollectionContactSheet(id)}
                onPickItem={handlePickContainerItem}
                selectedContainerFolderId={selectedContainerFolderId}
                onSelectFolder={selectContainerFolder}
                onNewFolder={(cid, parent) => void handleNewContainerFolder(cid, parent)}
                onRenameFolder={openVirtualFolderRename}
                onDeleteFolder={(cid, fid) => requestDeleteContainerFolder(cid, fid)}
              />
            </CollapsibleSection>
            <CollapsibleSection title="Favorites">
              <FolderRowList
                paths={favoriteFolders}
                libraryNames={libraryNameMap}
                selectedKey={currentFolderKey}
                onOpen={openFolderKey}
                onToggleFavorite={toggleFavoriteKey}
                isFavorite={isFavoriteKey}
              />
            </CollapsibleSection>
            <CollapsibleSection title="Recent">
              <FolderRowList
                paths={visibleRecentFolders}
                libraryNames={libraryNameMap}
                selectedKey={currentFolderKey}
                onOpen={openFolderKey}
                onToggleFavorite={toggleFavoriteKey}
                isFavorite={isFavoriteKey}
              />
            </CollapsibleSection>
            <CollapsibleSection title="Tags">
              <TagsSidebar
                headerless
                libraryId={selectedLibraryId}
                tags={allTags}
                selectedTagIds={selectedTagIds}
                onToggle={handleToggleTag}
                onClear={() => setSelectedTagIds(new Set())}
                onDelete={handleDeleteTag}
              />
            </CollapsibleSection>
            {printBeds.length > 0 && (
              <PrintBedFacet
                beds={printBeds}
                selectedBedId={selectedBedId}
                onChange={setSelectedBedId}
              />
            )}
          </Stack>
        </div>
      )}
    </Stack>
  );

  const navCrumbs: { label: string; path: string | null }[] = [];
  if (selectedLibrary) {
    navCrumbs.push({ label: selectedLibrary.name, path: '' });
    if (selectedCollection) {
      // "vf:" paths are container folders: "vf:" = the container itself, "vf:12" = folder 12.
      navCrumbs.push({ label: selectedCollection.name, path: 'vf:' });
      const chain: ContainerFolder[] = [];
      let cur = containerFolders.find((f) => f.id === selectedContainerFolderId);
      while (cur) {
        chain.unshift(cur);
        const parentId: number | null = cur.parentId;
        cur = parentId == null ? undefined : containerFolders.find((f) => f.id === parentId);
      }
      chain.forEach((f) => navCrumbs.push({ label: f.name, path: 'vf:' + f.id }));
    } else {
      if (selectedFolderPath) {
        const segs = selectedFolderPath.split('/');
        segs.forEach((s, i) => navCrumbs.push({ label: s, path: segs.slice(0, i + 1).join('/') }));
      }
      if (viewScope === 'tree') navCrumbs.push({ label: 'All files', path: null });
    }
  }
  const inlineNav = (
    <InlineNav
      canBack={nav.index > 0}
      canForward={nav.index < nav.stack.length - 1}
      canUp={selectedFolderPath !== '' || viewScope !== 'normal' || selectedCollectionId != null}
      onBack={goBack}
      onForward={goForward}
      onUp={goUp}
      crumbs={navCrumbs}
      onNavigate={(p) =>
        p.startsWith('vf:')
          ? setSelectedContainerFolderId(p.length > 3 ? Number(p.slice(3)) : null)
          : selectFolder(p)
      }
    />
  );

  const sortToolbar = (
    <ViewSortToolbar sort={sort} onSortChange={setSort} view={viewMode} onViewChange={setViewMode} />
  );

  const gridPane = !selectedLibrary ? (
    <Center h="100%">
      <Stack align="center" gap="xs">
        <Text c="dimmed">No libraries yet.</Text>
        <Text size="sm" c="dimmed">
          Click "Add library" in the sidebar to point Game Asset Manager at a folder of 3D, Image, Audio files whatever.
        </Text>
      </Stack>
    </Center>
  ) : !selectedLibrary.online ? (
    <OfflineState library={selectedLibrary} />
  ) : viewMode === 'list' ? (
    <Stack gap={0} h="100%">
      <Group
        h={32}
        px={12}
        gap={6}
        justify="space-between"
        style={{
          flexShrink: 0,
          borderBottom: '1px solid var(--mantine-color-dark-4)',
          background: 'var(--mantine-color-dark-7)'
        }}
      >
        <Text size="xs" c="dimmed">
          {displayedFiles.length} {displayedFiles.length === 1 ? 'item' : 'items'}
          {selectedFileIds.size > 0 && ` · ${selectedFileIds.size} selected`}
        </Text>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center' }}>
          {inlineNav}
        </div>
      </Group>
      <FileListView
        libraryId={selectedLibrary.id}
        files={displayedFiles}
        folders={gridFolders}
        onOpenFolder={selectFolder}
        onDropOnFolder={handleDropOnFolder}
        onFolderContextMenu={(node, x, y) =>
          setFolderMenu({ opened: true, x, y, path: node.path, name: node.name })
        }
        thumbVersions={thumbVersions}
        selectedIds={selectedFileIds}
        primaryId={primaryFileId}
        onTileClick={handleTileClick}
        onOpenFile={openOnDouble ? openFile : undefined}
        onSelectFiles={selectFileIds}
        onTileContextMenu={handleTileContextMenu}
      />
    </Stack>
  ) : (
    <ThumbGrid
      libraryId={selectedLibraryId}
      files={files}
      emptyTitle={hasSubfolders && showFolders ? 'No files directly in this folder.' : undefined}
      emptyHint={hasSubfolders && showFolders ? 'Open a subfolder above.' : undefined}
      folders={selectedCollectionId != null ? containerGridFolders : gridFolders}
      headerNav={inlineNav}
      onSelectFiles={selectFileIds}
      onNewFolder={handleNewFolder}
      selectFolderRequest={newFolderSelect}
      onPaste={selectedCollectionId != null ? handlePasteFiles : handleClipPaste}
      onDropOnFolder={handleDropOnFolder}
      canPaste={
        selectedCollectionId != null ? canPaste : canPasteReal && realIds.has(selectedLibraryId ?? '')
      }
      onRenameFolder={handleGridRenameFolder}
      onClearFileSelection={clearSelection}
      onOpenFolder={(path) =>
        selectedCollectionId != null ? setSelectedContainerFolderId(Number(path)) : selectFolder(path)
      }
      onFolderContextMenu={(node, x, y) =>
        selectedCollectionId != null
          ? setVfMenu({ opened: true, x, y, id: Number(node.path), name: node.name })
          : setFolderMenu({ opened: true, x, y, path: node.path, name: node.name })
      }
      selectedIds={selectedFileIds}
      primaryId={primaryFileId}
      thumbVersions={thumbVersions}
      onTileClick={handleTileClick}
      onOpenFile={openOnDouble ? openFile : undefined}
      onTileContextMenu={handleTileContextMenu}
    />
  );

  const contentPane = (
    <Stack gap={0} h="100%">
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
          {gridPane}
        </div>
      </div>
      <FolderContextMenu
        state={folderMenu}
        onClose={() => setFolderMenu((m) => ({ ...m, opened: false }))}
        isFavorite={isFavoriteFolder}
        onToggleFavorite={toggleFavoriteFolder}
        onRename={handleRenameFolder}
        onReveal={handleRevealFolder}
        onRescan={handleRescanFolder}
        onZip={handleZipFolder}
        onInfo={openFolderInfo}
      />
      {createPortal(
        <Menu
          opened={vfMenu.opened}
          onChange={(open) => {
            if (!open) setVfMenu((m) => ({ ...m, opened: false }));
          }}
          position="bottom-start"
          floatingStrategy="fixed"
          offset={0}
          withinPortal
          shadow="md"
          width={210}
        >
          <Menu.Target>
            <div
              style={{
                position: 'fixed',
                top: vfMenu.y,
                left: vfMenu.x,
                width: 1,
                height: 1,
                pointerEvents: 'none'
              }}
            />
          </Menu.Target>
          <Menu.Dropdown className={GLASS_POPOVER_CLASS}>
            <Menu.Label>{vfMenu.name}</Menu.Label>
            <Menu.Item
              leftSection={<IconEdit size={14} />}
              onClick={() => {
                setVfMenu((m) => ({ ...m, opened: false }));
                if (selectedCollectionId != null) openVirtualFolderRename(selectedCollectionId, vfMenu.id, vfMenu.name);
              }}
            >
              Rename
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item
              color="red"
              leftSection={<IconTrash size={14} />}
              onClick={() => {
                setVfMenu((m) => ({ ...m, opened: false }));
                if (selectedCollectionId != null) requestDeleteContainerFolder(selectedCollectionId, vfMenu.id);
              }}
            >
              Delete folder
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>,
        document.body
      )}
    </Stack>
  );
  // What the preview shows. Falls back to the selection if the opened file is gone.
  const openedFile = useMemo(() => {
    const f = openOnDouble ? files.find((x) => x.id === openedFileId) : undefined;
    return f ? decodeFileRecord(f) : null;
  }, [files, openedFileId, openOnDouble]);
  const previewFile = openedFile ?? primaryFile;

  const previewPane = (
    <PreviewPane
    
      libraryId={previewFile?.libraryId ?? selectedLibraryId}
      file={previewFile}
      selectionCount={selectedFileIds.size}
      lightingStyle={lightingStyle}
      onLightingStyleChange={setLightingStyleState}
      onRerenderThumb={handleRerenderThumb}
      onMaximize={() => setFullscreenOpen(true)}
      activeAudio={activeAudio}
      audioQueue={audioQueue}
      onMiniModeChange={(mini) => {
      miniModeRef.current = mini;
      window.dispatchEvent(new CustomEvent(MINI_STATE_EVENT, { detail: mini }));
      }}
    />
  );

  const metadataPane = (
    <div style={{ height: '100%' }}>
      <MetadataPanel
        libraryId={primaryFile?.libraryId ?? selectedLibraryId}
        primaryFile={primaryFile}
        selectedFiles={selectedFiles}
        allTags={allTags}
        collections={collections}
        activeCollectionId={selectedCollectionId}
        tagRefreshKey={tagRefreshKey}
        onBulkAddTag={handleBulkAddTag}
        onBulkRemoveTag={handleBulkRemoveTag}
        onBulkSetOrientation={handleBulkSetOrientation}
        onBulkSetRating={handleBulkSetRating}
        onBulkSetColorLabel={handleBulkSetColorLabel}
        onBulkRerender={handleBulkRerender}
        onBatchRename={() => setBatchRenameOpen(true)}
        onCompare={() => setCompareOpen(true)}
        onPlayAsPlaylist={playSelectionAsPlaylist}
        queueStatus={
          playQueue ? { position: playQueue.index + 1, total: playQueue.ids.length } : null
        }
        onStopPlaylist={() => setPlayQueue(null)}
        onAddToCollection={handleAddToCollection}
        onRemoveFromCollection={handleRemoveFromCollection}
        onCreateCollection={handleCreateCollection}
      />
    </div>
  );

  return (
    <>
    <GlassStyles />
    <ScrollbarStyles />
    <style>{`
      /* Glass effect OFF: no blur anywhere, glass surfaces get a solid background */
      :root[data-gam-glass='off'] *,
      :root[data-gam-glass='off'] *::before,
      :root[data-gam-glass='off'] *::after {
        -webkit-backdrop-filter: none !important;
        backdrop-filter: none !important;
      }
      :root[data-gam-glass='off'] .${GLASS_CLASS},
      :root[data-gam-glass='off'] .${GLASS_POPOVER_CLASS},
      :root[data-gam-glass='off'] .gam-root,
      :root[data-gam-glass='off'] .mantine-Notification-root,
      :root[data-gam-glass='off'] .mantine-Menu-dropdown,
      :root[data-gam-glass='off'] .mantine-Popover-dropdown {
        background: var(--mantine-color-dark-7) !important;
        background-image: none !important;
      }
    `}</style>
    <FolderGlyphStyles />
    <style>{`
      [data-drop-hover='true'] {
        outline: 2px solid var(--mantine-color-indigo-3) !important;
        outline-offset: -2px;
        border-radius: 6px;
        background: color-mix(in srgb, var(--mantine-color-indigo-4) 24%, transparent) !important;
      }
    `}</style>
    <style>{`
      /* Custom title bar: the top row drags the window, controls stay clickable,
         and the right side leaves room for the Windows window buttons. */
      .gam-titlebar { -webkit-app-region: drag; padding-right: 146px !important; transition: padding-right 360ms cubic-bezier(0.22, 1, 0.36, 1); }
      html[data-gam-fs='true'] .gam-titlebar { padding-right: 16px !important; transition-delay: 280ms; }
      .gam-titlebar button,
      .gam-titlebar a,
      .gam-titlebar input,
      .gam-titlebar [role="combobox"],
      .gam-titlebar .mantine-Select-root { -webkit-app-region: no-drag; }
      /* wh3d-round: capsule shapes in the top bar (colors and sizes untouched) */
      .mantine-AppShell-header .mantine-Input-input,
      .mantine-AppShell-header .mantine-TextInput-input,
      .mantine-AppShell-header .mantine-Select-input {
        border-radius: 999px !important;
      }
      .mantine-AppShell-header .mantine-Button-root {
        border-radius: 999px !important;
      }
      /* Glass notifications (same look as the Containers box) */
      .mantine-Notification-root {
        border-radius: 22px !important;
        padding: 12px 16px 12px 22px !important;
        background:
          linear-gradient(135deg, rgba(99, 102, 241, 0.16), rgba(140, 30, 50, 0.12)),
          color-mix(in srgb, var(--mantine-color-dark-7) 55%, transparent) !important;
        -webkit-backdrop-filter: blur(26px) saturate(165%);
        backdrop-filter: blur(26px) saturate(165%);
        border: 1px solid rgba(255, 255, 255, 0.16) !important;
        box-shadow: 0 14px 38px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.16) !important;
      }
      .mantine-Notification-root::before {
        top: 12px !important;
        bottom: 12px !important;
        left: 9px !important;
        width: 4px !important;
        border-radius: 999px !important;
      }
      .mantine-Notification-title { color: var(--mantine-color-text) !important; font-weight: 600; }
      .mantine-Notification-description { color: var(--mantine-color-dimmed) !important; }
      .mantine-Notification-closeButton { border-radius: 50% !important; }
      /* Long names in menu titles end with ... instead of leaving the box */
      .mantine-Menu-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `}</style>
    {/* GLASS TOGGLE: {glassUi ? <GlassStyles /> : <NormalStyles />} */}
    <AppShell header={{ height: 88 }} padding={0}>
      <AppShell.Header withBorder={false}>
        <style>{fullscreenChromeCss()}</style>
        <WindowControls />
        <Stack gap={0} h="100%">
          <Group className="gam-titlebar" h={44} px="md" gap="md" wrap="nowrap">
            <Tooltip label="Switch or add libraries">
              <UnstyledButton
                ref={librariesButtonRef}
                onClick={() => librariesPanel.set(true)}
                aria-label="Libraries"
                style={{
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 10px',
                  borderRadius: 999,
                  background: 'color-mix(in srgb, var(--mantine-color-indigo-4) 12%, transparent)',
                  border: '1px solid color-mix(in srgb, var(--mantine-color-indigo-4) 30%, transparent)'
                }}
              >
                <Logo size={22} />
                <Text fw={600}>Libraries</Text>
                <IconChevronDown size={14} />
              </UnstyledButton>
            </Tooltip>            <Divider orientation="vertical" />
            <Group gap={2} wrap="nowrap" style={{ flexShrink: 0 }}>
              <Tooltip label="Back (Alt+Left)">
                <ActionIcon
                  variant="subtle"
                  onClick={goBack}
                  disabled={nav.index <= 0}
                  aria-label="Back"
                >
                  <IconArrowLeft size={16} />
                </ActionIcon>
              </Tooltip>
              <Tooltip label="Forward (Alt+Right)">
                <ActionIcon
                  variant="subtle"
                  onClick={goForward}
                  disabled={nav.index >= nav.stack.length - 1}
                  aria-label="Forward"
                >
                  <IconArrowRight size={16} />
                </ActionIcon>
              </Tooltip>
              <Tooltip label="Up (Alt+Up)">
                <ActionIcon
                  variant="subtle"
                  onClick={goUp}
                  disabled={
                    selectedFolderPath === '' && viewScope === 'normal' && selectedCollectionId == null
                  }
                  aria-label="Up one folder"
                >
                  <IconArrowUp size={16} />
                </ActionIcon>
              </Tooltip>
            </Group>
            <Breadcrumbs              library={selectedLibrary}
              folderPath={selectedFolderPath}
              collectionName={selectedCollection?.name ?? null}
              scope={viewScope}
              onNavigate={selectFolder}
            />
            <div style={{ flex: 1 }} />
            <CacheRebuildStatus status={cacheStatus} onCancel={handleCancelCacheRebuild} />
            {cacheStatus?.state !== 'rebuilding' && <ThumbLoadStatus load={thumbLoad} />}
            <ScanStatusBadge status={scanStatus} onCancel={handleCancelScan} />
            <Tooltip label="Rescan library">
              <ActionIcon
                variant="subtle"
                onClick={handleRescan}
                disabled={!selectedLibraryId || scanStatus?.state === 'scanning'}
                aria-label="Rescan"
              >
                <IconRefresh size={16} />
              </ActionIcon>
            </Tooltip>
            <Select
              size="xs"
              w={140}
              placeholder="Workspace"
              value={workspace}
              onChange={(v) => applyWorkspace(v as Workspace | null)}
              data={Object.entries(WORKSPACES).map(([id, def]) => ({
                value: id,
                label: def.label
              }))}
              comboboxProps={{ withinPortal: true }}
              clearable
            />
            <Tooltip label="Support Game Asset Manager">
              <ActionIcon
                variant="subtle"
                component="a"
                href="https://linktr.ee/ichbinaydin"
                target="_blank"
                rel="noreferrer"
                aria-label="Support Game Asset Manager"
              >
                <IconHeart size={16} />
              </ActionIcon>
            </Tooltip>

            <Menu shadow="md" width={180} position="bottom-end">
              <Menu.Target>
                <Tooltip label="Theme">
                  <ActionIcon variant="subtle" aria-label="Change theme">
                    <IconPalette size={16} />
                  </ActionIcon>
                </Tooltip>
              </Menu.Target>
              <Menu.Dropdown className={glassUi ? GLASS_POPOVER_CLASS : undefined}>
                {THEMES.map((t) => (
                  <Menu.Item
                    key={t.id}
                    onClick={() => setThemeId(t.id)}
                    rightSection={t.id === themeId ? <IconCheck size={14} /> : null}
                  >
                    {t.label}
                  </Menu.Item>
                ))}
                {/* GLASS TOGGLE:
                <Menu.Divider />
                <Menu.Item
                  closeMenuOnClick={false}
                  onClick={toggleGlassUi}
                  rightSection={glassUi ? <IconCheck size={14} /> : null}
                >
                  Glass effect
                </Menu.Item>
                */}
              </Menu.Dropdown>
            </Menu>
            <Tooltip label="Preferences">
              <ActionIcon
                ref={preferencesButtonRef}
                variant="subtle"
                onClick={() => preferencesPanel.set(true)}
                aria-label="Preferences"
              >
                <IconSettings size={16} />
              </ActionIcon>
            </Tooltip>
          </Group>
          <Divider />
          <Group h={44} px="md" gap="md" wrap="nowrap">
            <SearchBar
              query={searchInput}
              onQueryChange={setSearchInput}
              selectedExtensions={selectedExtensions}
              onToggleExtension={handleToggleExtension}
              onSetExtensions={handleSetExtensions}
              onClearExtensions={() => setSelectedExtensions(new Set())}
              onClearAllFilters={() => {
                setSelectedExtensions(new Set());
                setSelectedTagIds(new Set());
                setMinRating(0);
                setSelectedColorLabels(new Set());
                setDuplicatesOnly(false);
              }}
              libraryName={selectedLibrary?.name ?? null}
                            matchBadge={
                filterActive ? (
                  <Badge size="sm" variant="light" color="indigo">
                    {files.length} match{files.length === 1 ? '' : 'es'}
                  </Badge>
                ) : undefined
              }
            />

            <div style={{ flex: 1 }} />
            {sortToolbar}
            <Tooltip
              label="Show only files whose exact content (SHA-256) matches at least one other file"
              withinPortal
            >
              <Button
                size="xs"
                variant={duplicatesOnly ? 'filled' : 'light'}
                color="grape"
                leftSection={<IconCopy size={14} />}
                onClick={() => setDuplicatesOnly((v) => !v)}
              >
                Duplicates
              </Button>
            </Tooltip>
            {duplicatesOnly && (
              <Tooltip
                label="Select every redundant copy (keeps the first file in each group) — then Delete to trash them"
                withinPortal
              >
                <Button
                  size="xs"
                  variant="light"
                  color="red"
                  disabled={files.length === 0}
                  onClick={selectDuplicatesToTrim}
                >
                  Select extras
                </Button>
              </Tooltip>
            )}
          </Group>
        </Stack>
      </AppShell.Header>

      <AppShell.Main style={{ height: '100vh' }}>
        <PanelGroup
          ref={outerPanelGroupRef}
          direction="horizontal"
          autoSaveId="wh3d:panes"
          style={{ height: '100%' }}
        >
          <Panel className="gam-pane" defaultSize={22} minSize={12} order={1}>
            {leftSidebar}
          </Panel>
          <PanelResizeHandle className="wh3d-resize-handle wh3d-resize-handle--col" />
          <Panel defaultSize={53} minSize={25} order={2}>
            <PanelGroup
              ref={innerPanelGroupRef}
              direction="vertical"
              autoSaveId="wh3d:middle-panes"
              style={{ height: '100%' }}
            >
              <Panel className="gam-pane" defaultSize={55} minSize={20} order={1}>
                {previewPane}
              </Panel>
              <PanelResizeHandle className="wh3d-resize-handle wh3d-resize-handle--row" />
              <Panel className="gam-pane" defaultSize={45} minSize={20} order={2}>
                <div
                  style={{
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    borderTop: 'none'
                  }}
                >
                  {contentPane}
                </div>
              </Panel>
            </PanelGroup>
          </Panel>
          <PanelResizeHandle className="wh3d-resize-handle wh3d-resize-handle--col" />
          <Panel className="gam-pane" defaultSize={25} minSize={15} order={3}>
            {metadataPane}
          </Panel>
        </PanelGroup>
      </AppShell.Main>

      <LibrariesHost
        buttonRef={librariesButtonRef}
        withCloseButton={false}
        size={420}
        radius="lg"
        overlayProps={{ backgroundOpacity: 0.45, blur: 6 }}
        classNames={{ content: GLASS_POPOVER_CLASS }}
      >
        <LibrarySidebar
          libraries={libraries}
          selectedId={selectedLibraryId}
          onSelect={(id) => {
            setSelectedLibraryId(id);
            librariesPanel.set(false);
          }}
          onAdd={handleAdd}
          onRename={handleRename}
          onReveal={handleReveal}
          onRescan={handleRescanLibrary}
          onReload={handleReloadLibrary}
          onSetPath={handleSetLibraryPath}
          onRemove={handleRemove}
          onRemoveAndDeleteCache={handleRemoveAndDeleteCache}
        />
      </LibrariesHost>

      <PreferencesHost
        anchor={preferencesButtonRef}
        libraryId={selectedLibraryId}
        themeId={themeId}
        onThemeChange={setThemeId}
        windowOpacity={windowOpacity}
        onWindowOpacityChange={setWindowOpacity}
      />

      <BatchRenameModal
        opened={batchRenameOpen}
        libraryId={selectedLibraryId}
        files={selectedFiles}
        onClose={() => setBatchRenameOpen(false)}
      />

      <FullscreenPreviewModal
        opened={fullscreenOpen}
        onClose={() => setFullscreenOpen(false)}
        libraryId={primaryFile?.libraryId ?? selectedLibraryId}
        file={primaryFile}
        lightingStyle={lightingStyle}
      />

      <DeleteConfirmModal
        opened={deleteConfirm.open}
        files={deleteConfirm.files}
        onCancel={() => setDeleteConfirm({ open: false, files: [] })}
        onConfirm={() => void performDelete()}
      />

      <FolderRenameGlassModal
        opened={folderRenameModal.open}
        currentName={folderRenameModal.currentName}
        onCancel={() => setFolderRenameModal({ open: false, folderPath: '', currentName: '' })}
        onConfirm={confirmFolderRename}
      />

      <FolderInfoGlassModal
        opened={folderInfo.open}
        libraryId={selectedLibraryId}
        path={folderInfo.path}
        name={folderInfo.name}
        onClose={() => setFolderInfo((i) => ({ ...i, open: false }))}
      />

      <FolderRenameGlassModal
        opened={newFolderOpen}
        title="New folder"
        confirmLabel="Create"
        allowUnchanged
        currentName="New folder"
        onCancel={() => setNewFolderOpen(false)}
        onConfirm={(name) => {
          setNewFolderOpen(false);
          void createFolderNamed(name);
        }}
      />

      <Modal
        opened={folderDeleteConfirm.open}
        onClose={() => setFolderDeleteConfirm((p) => ({ ...p, open: false }))}
        title="Delete folder?"
        centered
        size="sm"
        radius="lg"
        overlayProps={{ backgroundOpacity: 0.45, blur: 6 }}
        classNames={{ content: GLASS_POPOVER_CLASS }}
      >
        <Text size="sm">
          Delete &ldquo;{folderDeleteConfirm.name}&rdquo;? Files inside it go back up one level; no
          files are removed.
        </Text>
        <Group justify="flex-end" gap="sm" mt="md">
          <Button
            variant="default"
            radius="xl"
            onClick={() => setFolderDeleteConfirm((p) => ({ ...p, open: false }))}
          >
            Cancel
          </Button>
          <Button
            color="red"
            radius="xl"
            onClick={() => {
              const { containerId, folderId } = folderDeleteConfirm;
              setFolderDeleteConfirm((p) => ({ ...p, open: false }));
              void handleDeleteContainerFolder(containerId, folderId);
            }}
          >
            Delete
          </Button>
        </Group>
      </Modal>

      <MoveConfirmModal
        opened={moveConfirm.open}
        files={moveConfirm.files}
        toParentDir={moveConfirm.toParentDir}
        onCancel={() => setMoveConfirm({ open: false, files: [], toParentDir: '' })}
        onConfirm={() => void performMove()}
      />

      <CompareModal
        opened={compareOpen}
        onClose={() => setCompareOpen(false)}
        libraryId={selectedFiles[0]?.libraryId ?? selectedLibraryId}
        left={selectedFiles[0] ?? null}
        right={selectedFiles[1] ?? null}
        lightingStyle={lightingStyle}
      />

      <SmartCollectionModal
        opened={smartCollectionEditor.open}
        existing={smartCollectionEditor.existing}
        libraryId={selectedLibraryId}
        allTags={allTags}
        onClose={() => setSmartCollectionEditor({ open: false, existing: null })}
        onSaved={(c) => {
          // Refresh the collection list (handled via collections-changed event)
          // and jump to the saved collection so the user sees their query in action.
          setSelectedCollectionId(c.id);
          setSelectedFolderPath('');
        }}
      />

      {selectedLibraryId && (
        <ThumbContextMenu
          opened={contextMenu.open}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={closeContextMenu}
          libraryId={primaryFile?.libraryId ?? selectedLibraryId}
          selectedFiles={selectedFiles}
          primaryFile={primaryFile}
          onOpenPreferences={() => preferencesPanel.set(true)}
          allTags={allTags}
          collections={collections}
          activeCollectionId={selectedCollectionId}
          onBulkAddTag={handleBulkAddTag}
          onBulkRemoveTag={handleBulkRemoveTag}
          onBulkRerender={handleBulkRerender}
          onBatchRename={() => setBatchRenameOpen(true)}
          onDuplicate={() => void performDuplicate()}
          onDelete={requestDelete}
          onAddToCollection={handleAddToCollection}
          onRemoveFromCollection={handleRemoveFromCollection}
          onCreateCollection={handleCreateCollection}
        />
      )}
    </AppShell>
    </>
  );
}

function InlineNav({
  canBack,
  canForward,
  canUp,
  onBack,
  onForward,
  onUp,
  crumbs,
  onNavigate
}: {
  canBack: boolean;
  canForward: boolean;
  canUp: boolean;
  onBack: () => void;
  onForward: () => void;
  onUp: () => void;
  crumbs: { label: string; path: string | null }[];
  onNavigate: (path: string) => void;
}) {
  return (
    <Group gap={2} wrap="nowrap" style={{ minWidth: 0, overflow: 'hidden' }}>
      <ActionIcon size="sm" variant="subtle" onClick={onBack} disabled={!canBack} aria-label="Back">
        <IconArrowLeft size={14} />
      </ActionIcon>
      <ActionIcon
        size="sm"
        variant="subtle"
        onClick={onForward}
        disabled={!canForward}
        aria-label="Forward"
      >
        <IconArrowRight size={14} />
      </ActionIcon>
      <ActionIcon size="sm" variant="subtle" onClick={onUp} disabled={!canUp} aria-label="Up">
        <IconArrowUp size={14} />
      </ActionIcon>
      <Group
        gap={4}
        wrap="nowrap"
        ml={6}
        style={{
          minWidth: 0,
          overflow: 'hidden',
          padding: '1px 10px',
          borderRadius: 999,
          background: 'color-mix(in srgb, var(--mantine-color-indigo-4) 14%, transparent)',
          border: '1px solid color-mix(in srgb, var(--mantine-color-indigo-4) 38%, transparent)'
        }}
      >
        {crumbs.map((c, i) => (
          <Group key={i} gap={4} wrap="nowrap">
            {i > 0 && (
              <Text size="xs" c="dimmed">
                /
              </Text>
            )}
            <UnstyledButton
              disabled={c.path === null}
              onClick={() => c.path !== null && onNavigate(c.path)}
            >
              <Text size="xs" fw={i === crumbs.length - 1 ? 600 : 500} c="indigo.2" truncate>
                {c.label}
              </Text>
            </UnstyledButton>
          </Group>
        ))}
      </Group>
    </Group>
  );
}

function ShowAllInLibraryLink({
  folderName,
  active,
  onClick
}: {
  folderName: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip
      label={
        active
          ? 'Click again to go back to the normal view'
          : `List every file inside "${folderName}" and all of its subfolders`
      }
    >
      <button
        type="button"
        onClick={onClick}
        style={{
          appearance: 'none',
          border: 'none',
          font: 'inherit',
          textAlign: 'left',
          cursor: 'pointer',
          display: 'block',
          width: '100%',
          boxSizing: 'border-box',
          padding: '6px 8px',
          borderRadius: 4,
          fontSize: 13,
          lineHeight: 1.5,
          color: active ? 'var(--mantine-color-indigo-3)' : 'var(--mantine-color-gray-3)',
          background: active ? 'var(--mantine-color-dark-5)' : 'transparent',
          fontWeight: active ? 600 : 500,
          whiteSpace: 'normal'
        }}
      >
        Show all files in current folder:{' '}
        <span style={{ color: 'var(--mantine-color-indigo-3)' }}>{folderName}</span>
      </button>
    </Tooltip>
  );
}

function Breadcrumbs({
  library,
  folderPath,
  collectionName,
  scope,
  onNavigate
}: {
  library: LibrarySummary | null;
  folderPath: string;
  collectionName: string | null;
  scope: 'normal' | 'tree';
  onNavigate: (path: string) => void;
}) {
  if (!library)
    return (
      <Text size="sm" c="dimmed">
        No library
      </Text>
    );
  const segments = collectionName ? [] : folderPath ? folderPath.split('/') : [];
  return (
    <Group
      gap={4}
      wrap="nowrap"
      style={{
        minWidth: 0,
        overflow: 'hidden',
        padding: '4px 14px',
        borderRadius: 999,
        background: 'color-mix(in srgb, var(--mantine-color-indigo-4) 16%, transparent)',
        border: '1px solid color-mix(in srgb, var(--mantine-color-indigo-4) 45%, transparent)',
        boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.12)'
      }}
    >
      <UnstyledButton onClick={() => onNavigate('')}>
        <Text size="sm" fw={600} c="indigo.2" truncate>
          {library.name}
        </Text>
      </UnstyledButton>
      {collectionName != null && (
        <Group gap={4} wrap="nowrap">
          <Text size="sm" c="dimmed">
            /
          </Text>
          <Badge size="sm" variant="light" color="indigo">
            {collectionName}
          </Badge>
        </Group>
      )}
      {segments.map((seg, i) => (
        <Group key={i} gap={4} wrap="nowrap">
          <Text size="sm" c="dimmed">
            /
          </Text>
          <UnstyledButton onClick={() => onNavigate(segments.slice(0, i + 1).join('/'))}>
            <Text size="sm" c="indigo.1" truncate>
              {seg}
            </Text>
          </UnstyledButton>
        </Group>
      ))}
      {scope === 'tree' && collectionName == null && (
        <Group gap={4} wrap="nowrap">
          <Text size="sm" c="dimmed">
            /
          </Text>
          <Badge size="sm" variant="light" color="teal">
            All files
          </Badge>
        </Group>
      )}
    </Group>
  );
}
function ScanStatusBadge({
  status,
  onCancel
}: {
  status: ScanProgress | null;
  onCancel: () => void;
}) {
  if (!status) return null;
  if (status.state === 'scanning') {
    return (
      <Group gap={6} wrap="nowrap">
        <Text size="xs" c="dimmed">
          Scanning · {status.filesSeen} files
        </Text>
        <Progress
          value={100}
          animated
          w={90}
          size="sm"
          radius="xl"
          aria-label="Scanning folder"
        />
        <Tooltip label="Cancel scan">
          <ActionIcon variant="subtle" color="gray" size="sm" onClick={onCancel} aria-label="Cancel scan">
            <IconX size={14} />
          </ActionIcon>
        </Tooltip>
      </Group>
    );
  }
  if (status.state === 'error') {
    return (
      <Badge size="sm" color="red" variant="light">
        Scan error
      </Badge>
    );
  }
  if (status.state === 'cancelled') {
    return (
      <Text size="xs" c="dimmed">
        Scan cancelled · {status.filesSeen} files
      </Text>
    );
  }
  if (status.state === 'watching') {
    const total = status.inserted + status.updated;
    return (
      <Text size="xs" c="dimmed">
        Loaded · {status.filesSeen} files{total > 0 ? ` (+${total} new)` : ''}
      </Text>
    );
  }
  return null;
}

/**
 * Toolbar widget shown whenever thumbnails are still being generated —
 * after adding a folder, a rescan, new files appearing, or a re-render
 * request. Same look as the cache-rebuild bar, minus the cancel button.
 */
function ThumbLoadStatus({ load }: { load: ThumbLoad | null }) {
  if (!load) return null;
  const pct = load.total > 0 ? Math.round((load.done / load.total) * 100) : 0;
  return (
    <Group gap={6} wrap="nowrap">
      <Text size="xs" c="dimmed">
        Loading thumbnails · {load.done}/{load.total}
      </Text>
      <Progress value={pct} w={90} size="sm" radius="xl" aria-label="Thumbnail loading progress" />
    </Group>
  );
}

/**
 * Toolbar widget for an in-progress thumbnail-cache rebuild: a determinate
 * progress bar (done/total) plus a cancel button. Renders nothing unless a
 * rebuild is actively running.
 */
function CacheRebuildStatus({
  status,
  onCancel
}: {
  status: CacheProgress | null;
  onCancel: () => void;
}) {
  if (!status || status.state !== 'rebuilding') return null;
  const pct = status.total > 0 ? Math.round((status.done / status.total) * 100) : 0;
  return (
    <Group gap={6} wrap="nowrap">
      <Text size="xs" c="dimmed">
        Rebuilding thumbnails · {status.done}/{status.total}
      </Text>
      <Progress value={pct} w={90} size="sm" radius="xl" aria-label="Thumbnail rebuild progress" />
      <Tooltip label="Cancel rebuild">
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          onClick={onCancel}
          aria-label="Cancel rebuild"
        >
          <IconX size={14} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );
}

function OfflineState({ library }: { library: LibrarySummary }) {
  return (
    <Center h="100%">
      <Stack align="center" gap={4}>
        <Text fw={600}>{library.name} is offline</Text>
        <Text size="sm" c="dimmed">
          The library mount path was not found:
        </Text>
        <Text size="sm" c="dimmed" style={{ fontFamily: 'monospace' }}>
          {library.mountPath}
        </Text>
        <Text size="xs" c="dimmed" mt="md">
          Mount the volume or update the path in your libraries.json, then restart the app.
        </Text>
      </Stack>
    </Center>
  );
}
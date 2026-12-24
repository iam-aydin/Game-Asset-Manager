import type { LocalLyrics, LyricsSaveResult, LyricsSearchResult, LyricsNameSearchResult, TranslateResult } from './lyrics';
/**
 * Cross-process types shared between main, preload, and renderer.
 * The preload bridge re-exports a typed `IpcApi` that the renderer consumes.
 */

export interface LibrarySummary {
  id: string;
  name: string;
  mountPath: string;
  online: boolean;
  lastSeen: number;
}

export interface AddLibraryRequest {
  mountPath: string;
  name?: string;
}

export type AddLibraryResult =
  | { ok: true; library: LibrarySummary }
  | { ok: false; error: string };

export interface RemoveLibraryRequest {
  id: string;
  /** When true, also delete this library's cached DB, thumbnails and backups from app data. */
  deleteCache?: boolean;
}

export type RemoveLibraryResult =
  | { ok: true }
  | { ok: false; error: string };

export interface RenameLibraryRequest {
  id: string;
  name: string;
}

export type RenameLibraryResult =
  | { ok: true; library: LibrarySummary }
  | { ok: false; error: string };

export type RevealLibraryResult =
  | { ok: true }
  | { ok: false; error: string };

export interface PickFolderResult {
  canceled: boolean;
  path?: string;
}

import type { LightingStyle } from './lighting-types';
import type { FileOrientation } from './orientation';
import type { ColorLabel } from './ratings';
import type { SortSpec } from './sort';
export type { FileOrientation } from './orientation';
export type { ColorLabel } from './ratings';

export interface FileRecord {
  id: number;
  /** Library that owns this file. Stamped at the IPC boundary; the per-library
   *  SQLite DB doesn't store it because each DB is already scoped to one
   *  library. Knowing this per-file is what makes "All Libraries" mode possible
   *  — every renderer code path that builds a wh3d-thumb:// / wh3d-file:// URL
   *  or invokes a per-file IPC dispatches by `file.libraryId` rather than a
   *  global "active library" id. */
  libraryId: string;
  relPath: string;
  parentDir: string;
  filename: string;
  ext: string;
  sizeBytes: number;
  mtimeMs: number;
  sha256: string | null;
  /**
   * SHA-256 over the file's raw bytes, computed during scan for new/changed
   * files. Drives exact-duplicate detection. Null until the file has been
   * hashed (or when its content could not be read).
   */
  contentSha256: string | null;
  metadataJson: string | null;
  createdAt: number;
  updatedAt: number;
  /**
   * True when this file has a non-stale thumbnail row in the DB. The renderer
   * uses this to choose between the rendered <img src="wh3d-thumb://..."> and
   * the placeholder colored tile.
   */
  hasThumb: boolean;
  /**
   * Last error message from a persistent render failure (after exhausting
   * MAX_ATTEMPTS). Null when the file has not failed past the retry cap.
   * Cleared on a successful render or a forced rerender.
   */
  thumbError: string | null;
  /**
   * Effective orientation for this file (user override if set, otherwise the
   * format default). Used by the viewer and worker when loading the model
   * so the "up" axis matches Three.js's world +Y.
   */
  orientation: FileOrientation;
  /** True iff the user has set an explicit orientation override for this file. */
  orientationCustomized: boolean;
  /** Star rating 0..5. 0 = unrated. */
  rating: number;
  /** Color label, or null when unset. */
  colorLabel: ColorLabel | null;
  /** Free-text notes for the file. Empty string when unset. */
  notes: string;
  /** User-saved camera state — captured when the user grabs a custom thumbnail
   *  so reopening the file restarts the preview at the same angle. Null means
   *  "use the default frame-fit camera". */
  camera: CameraState | null;
}

/**
 * OrbitControls camera snapshot: world-space camera position, where it's
 * looking, and the orthographic-ish zoom factor. Plain arrays so it's
 * trivially JSON-serializable for IPC and DB storage.
 */
export interface CameraState {
  position: [number, number, number];
  target: [number, number, number];
  zoom: number;
}

function isVec3(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

export function isCameraState(value: unknown): value is CameraState {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as { position?: unknown; target?: unknown; zoom?: unknown };
  return (
    isVec3(v.position) &&
    isVec3(v.target) &&
    typeof v.zoom === 'number' &&
    Number.isFinite(v.zoom)
  );
}

/** A directory that contains at least one indexed file (immediate children only). */
export interface FolderRecord {
  parentDir: string;
  fileCount: number;
}

/**
 * One node in the folder tree as the renderer wants it. Includes inferred
 * intermediate directories that contain no files directly (parents of leaves
 * with files). `recursiveFileCount` totals files in this folder and below.
 */
export interface FolderTreeNode {
  /** POSIX path relative to library root; "" is the library root itself. */
  path: string;
  /** Display name — last segment of `path`, or library name for root. */
  name: string;
  immediateFileCount: number;
  recursiveFileCount: number;
  children: FolderTreeNode[];
}

/** Request to rename a folder (and everything under it) within a library. */
export interface RenameFolderRequest {
  libraryId: string;
  /** POSIX path relative to library root, e.g. "LOGOs/FMOD". Root ("") is not renameable this way. */
  folderPath: string;
  /** New leaf name only — not a full path. */
  newName: string;
}

export type RenameFolderResult =
  | { ok: true; newFolderPath: string }
  | { ok: false; error: string };

export type RevealFolderResult =
  | { ok: true }
  | { ok: false; error: string };

export type CreateFolderResult =
  | { ok: true; newFolderPath: string }
  | { ok: false; error: string };

export interface FolderInfo {
  /** Absolute path of the folder on disk. */
  absolutePath: string;
  /** Parent directory of the folder (the "Location" row). */
  location: string;
  sizeBytes: number;
  sizeOnDiskBytes: number;
  fileCount: number;
  folderCount: number;
  createdMs: number;
  modifiedMs: number;
}

export type FolderInfoResult =
  | { ok: true; info: FolderInfo }
  | { ok: false; error: string };

export type RescanFolderResult =
  | { ok: true }
  | { ok: false; error: string };

export interface ScanProgress {
  libraryId: string;
  state: 'idle' | 'scanning' | 'watching' | 'error' | 'cancelled';
  filesSeen: number;
  inserted: number;
  updated: number;
  /** Files matched by (size, mtime) to a missing path → preserved id and thumb. */
  renamed: number;
  removed: number;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
}

/**
 * Progress for a thumbnail-cache rebuild. `total` is the number of files that
 * needed (re-)rendering when the rebuild began; `done` counts renders that have
 * since completed (success or persistent failure). Both are zero when no
 * rebuild is running.
 */
export interface CacheProgress {
  libraryId: string;
  state: 'idle' | 'rebuilding' | 'complete' | 'cancelled';
  done: number;
  total: number;
  startedAt?: number;
  finishedAt?: number;
}

export type LibraryFilesEvent =
  | { kind: 'scan-progress'; libraryId: string; progress: ScanProgress }
  | { kind: 'scan-complete'; libraryId: string; progress: ScanProgress }
  | { kind: 'scan-cancelled'; libraryId: string; progress: ScanProgress }
  | { kind: 'cache-rebuild-progress'; libraryId: string; progress: CacheProgress }
  | { kind: 'cache-rebuild-complete'; libraryId: string; progress: CacheProgress }
  | { kind: 'files-changed'; libraryId: string }
  | { kind: 'thumb-rendered'; libraryId: string; fileId: number }
  | { kind: 'thumb-failed'; libraryId: string; fileId: number; error: string }
  | { kind: 'tags-changed'; libraryId: string; fileId?: number }
  | { kind: 'collections-changed'; libraryId: string; collectionId?: number }
  | { kind: 'integrity-failed'; libraryId: string; libraryName: string; error: string }
  | { kind: 'file-trashed'; libraryId: string; relPath: string }
  | { kind: 'undo-completed'; libraryId: string; label: string }
  | { kind: 'undo-failed'; libraryId: string; label: string; error: string };

export interface ListFilesRequest {
  libraryId: string;
  parentDir: string;
}

export interface ListFoldersRequest {
  libraryId: string;
}

export interface GetFileRequest {
  libraryId: string;
  fileId: number;
}

export interface FileQueryRequest {
  libraryId: string;
  /** Free-text FTS query; empty/undefined = browse without search. */
  query?: string;
  /** Folder scope; undefined = whole library. */
  parentDir?: string;
  /** When parentDir is set, true searches the subtree, false the immediate folder. */
  recursive?: boolean;
  /** Restrict to these extensions (lowercase). Empty/undefined = all. */
  extensions?: string[];
  /** Files must have ALL of these tag ids. Empty/undefined = no tag filter. */
  tagIds?: number[];
  /**
   * Restrict to files in this collection. Mutually exclusive with parentDir
   * in the UI; if both are supplied the collection wins.
   */
  collectionId?: number;
  /**
   * Container view only: undefined = the whole container, null = its top level,
   * a number = the files directly inside that virtual folder.
   */
  containerFolderId?: number | null;
  /** Restrict to files with at least this rating. 0 = no rating filter. */
  minRating?: number;
  /** Restrict to files carrying one of these labels. Empty/undefined = no filter. */
  colorLabels?: ColorLabel[];
  /**
   * When true, restrict results to files that are exact-content duplicates —
   * i.e. their `content_sha256` is shared by at least one other file in the
   * library. Combine with the other filters/scope as usual.
   */
  duplicatesOnly?: boolean;
  /**
   * Explicit ordering. When omitted, results are ordered by FTS rank (if a
   * query is set) else filename. Collection scope without a sort still uses
   * the manual `position` column.
   */
  sort?: SortSpec;
  limit?: number;
}

export type MoveFileResult =
  | { ok: true; toRelPath: string }
  | { ok: false; error: string };

export type DuplicateFileResult =
  | { ok: true; toRelPath: string }
  | { ok: false; error: string };

export type DeleteFileResult = { ok: true } | { ok: false; error: string };

export type ExportResult =
  | { ok: true; canceled: false; path: string; fileCount: number }
  | { ok: true; canceled: true }
  | { ok: false; error: string };

export interface BatchRenameItem {
  fileId: number;
  fromRelPath: string;
  toRelPath: string;
}

export type BatchRenameResult =
  | { ok: true; renamed: number }
  | {
    ok: false;
    /** Collisions detected before any FS work happened. */
    collisions?: string[];
    /** Free-form error when an FS move failed; previously-renamed items were rolled back. */
    error?: string;
  };

export interface TagRecord {
  id: number;
  name: string;
  parentId: number | null;
}

export interface TagWithCount extends TagRecord {
  fileCount: number;
}

/** Tree node returned by `tags.listTree()`. */
export interface TagTreeNode extends TagWithCount {
  children: TagTreeNode[];
}

export interface CollectionRecord {
  id: number;
  name: string;
  createdAt: number;
  updatedAt: number;
  /**
   * When non-null, the collection is "smart" — its membership is derived
   * from this saved query rather than the manual collection_files list.
   */
  smartQuery: import('./smart-query').SmartQuery | null;
}

export interface CollectionWithCount extends CollectionRecord {
  fileCount: number;
}

/** A virtual folder inside a container (exists only in the app, not on disk). */
export interface ContainerFolder {
  id: number;
  name: string;
  parentId: number | null;
  /** Files directly in this folder. */
  fileCount: number;
  /** Files in this folder and every folder below it. */
  totalCount: number;
}

/** One entry of a global container (may live in any library). */
export interface ContainerItem {
  libraryId: string;
  libraryName: string;
  relPath: string;
  filename: string;
  /** Id inside its own library, or null when that library is offline. */
  fileId: number | null;
}

/**
 * Structured metadata extracted by the thumbnail worker after model load.
 * Stored in `files.metadata_json`. The renderer displays a subset of these
 * fields and the keys are also indexed via FTS5 so users can search by
 * material name etc.
 */
export interface MeshValidation {
  /**
   * True iff every edge in the mesh is shared by exactly two triangles.
   * Null when the check was skipped (e.g. mesh too large or non-indexed
   * with too many vertices). Indeterminate / non-watertight meshes get a
   * warning badge in the UI.
   */
  isWatertight: boolean | null;
  /** Number of degenerate (zero-area) triangles. */
  degenerateTriangles: number;
  /** Whether the check was skipped — and if so, why. */
  skipped?: 'too-large' | 'non-indexed' | 'no-position';
}

export interface TextureInfo {
  /** PBR slot the texture is bound to, e.g. "map", "normalMap". */
  role: string;
  /** Display name. From `texture.name` if set, else the image src filename. */
  name: string;
}

/**
 * Rough "will this print cleanly?" heuristic. Combines watertightness, the
 * share of unsupported overhanging surface area, and a thin-wall proxy from
 * the bounding box. Not a slicer-grade analysis — a hint for triage.
 */
export interface PrintabilityReport {
  /** 0..100; higher is better. */
  score: number;
  rating: 'good' | 'fair' | 'poor';
  /** Short human-readable reasons that dragged the score down (may be empty). */
  factors: string[];
}

/**
 * Provenance / authoring metadata read directly from the file bytes rather than
 * the decoded geometry. All fields optional — present only when the source file
 * actually carries them.
 */
export interface FormatMetadata {
  /** 3MF document Title metadata. */
  title?: string;
  /** 3MF Designer (preferred) or Author metadata. */
  author?: string;
  /** 3MF Description metadata. */
  description?: string;
  /** 3MF LicenseTerms / License metadata. */
  license?: string;
  /** 3MF Copyright metadata. */
  copyright?: string;
  /** Authoring application that wrote the file (3MF Application metadata). */
  application?: string;
  /** Binary STL 80-byte header text, or the leading line of an ASCII STL. */
  stlHeader?: string;
  /** ASCII STL `solid <name>` name. */
  solidName?: string;
}

export interface SvgMetadata {
  /** Size in px from width/height, else from the viewBox. Null when unknown. */
  width: number | null;
  height: number | null;
  viewBox: string | null;
  elementCount: number;
  pathCount: number;
  hasText: boolean;
  hasScript: boolean;
  embeddedImages: number;
  hasGradients: boolean;
}
export interface ImageMetadata {
  width: number;
  height: number;
  bitDepth?: number;
  colorType?: string; // e.g. 'RGB', 'RGBA', 'Grayscale'
}

/**
 * Duration/sample-rate/channel info extracted from decoding the file with
 * the Web Audio API. Set when `thumbSource` is 'audio' and the codec was
 * decodable; absent when decoding failed (the thumbnail worker still emits
 * a placeholder tile in that case rather than failing the job).
 */
export interface AudioMetadata {
  durationSec: number;
  sampleRate: number;
  channels: number;
}

   export interface VideoMetadata {
     durationSec: number;
     audioSampleRate?: number;   // Hz
audioChannels?: number;
audioBitrateKbps?: number;
     width: number;
     height: number;
     fps?: number;
     videoCodec?: string;
     audioCodec?: string;
     bitrateKbps?: number;
   }


export interface ExtractedMetadata {
  vertexCount: number;
  triangleCount: number;
  meshCount: number;
  materialCount: number;
  hasTextures: boolean;
  boundingBox: {
    min: [number, number, number];
    max: [number, number, number];
    size: [number, number, number];
  };
  /** Source of the rendered thumbnail. */
thumbSource: 'gl' | 'model' | '3mf-embedded' | 'image' | 'audio' | 'video' | 'document';

  video?: VideoMetadata;
  /** Distinct material names encountered (max 32). */
  materialNames: string[];
  /** Set when mesh validation ran during render. Absent on older rows. */
  validation?: MeshValidation;
  /** Set when material textures were inspected during render. */
  textures?: TextureInfo[];
  /** Signed-tetrahedron mesh volume in mm³. Absent on older rows or when
   *  the mesh was too large to compute. Used by the print-cost estimator. */
  meshVolumeMm3?: number;
  /** Heuristic printability score. Absent on older rows or when no usable
   *  geometry was present to score. */
  printability?: PrintabilityReport;
  /** Format-specific provenance (3MF author/title/license, STL header).
   *  Absent when the file carries none or the format isn't byte-parsed. */
  format?: FormatMetadata;
  /** Pixel dimensions — set when thumbSource is 'image'. */
  imageWidth?: number;
  imageHeight?: number;
  /** Detailed image metadata block for 2D textures and images. */
  image?: ImageMetadata;
  /** Duration/sample-rate/channel block — set when thumbSource is 'audio'
   *  and the file was successfully decoded. */
  audio?: AudioMetadata;
  /** SVG details (size, viewBox, element counts). Set for .svg files. */
  svg?: SvgMetadata;
}

export interface IpcApi {
  getLyricsTranslation: (lines: string[]) => Promise<string[] | null>;
  translateLyrics: (lines: string[]) => Promise<TranslateResult>;
  loadLyrics: (libraryId: string, fileId: number) => Promise<LocalLyrics | null>;
  searchLyrics: (libraryId: string, fileId: number, duration: number) => Promise<LyricsSearchResult>;
  searchLyricsByName: (name: string) => Promise<LyricsNameSearchResult>;
  saveLyrics: (libraryId: string, fileId: number, text: string) => Promise<LyricsSaveResult>;
  pickFolder(): Promise<PickFolderResult>;
  listLibraries(): Promise<LibrarySummary[]>;
  addLibrary(req: AddLibraryRequest): Promise<AddLibraryResult>;
  removeLibrary(req: RemoveLibraryRequest): Promise<RemoveLibraryResult>;
  renameLibrary(req: RenameLibraryRequest): Promise<RenameLibraryResult>;
  revealLibrary(id: string): Promise<RevealLibraryResult>;

  /** Rename a folder (and every file beneath it) within a library. */
  renameFolder(req: RenameFolderRequest): Promise<RenameFolderResult>;
  /** Show a folder in Finder/Explorer. */
  revealFolder(libraryId: string, folderPath: string): Promise<RevealFolderResult>;
  /** Create a new empty folder ("New folder", "New folder (2)", ...) inside parentPath. */
  createFolder(libraryId: string, parentPath: string): Promise<CreateFolderResult>;
  /**
   * Re-scan for changes under a folder. NOTE: currently re-runs a full
   * library scan under the hood (the scanner service doesn't yet support
   * subtree-scoped scans) — kept as a separate IPC method/channel so a
   * true scoped scan can be dropped in later without touching callers.
   */
  rescanFolder(libraryId: string, folderPath: string): Promise<RescanFolderResult>;
  /** Disk-based properties of a folder: size, size on disk, file/folder counts, dates. */
  getFolderInfo(libraryId: string, folderPath: string): Promise<FolderInfoResult>;
  /** Zip a folder (and everything inside it) to <Desktop>/<folder name>.zip. */
  zipFolderToDesktop(
    libraryId: string,
    folderPath: string,
    jobId?: string
  ): Promise<
    { ok: true; path: string; fileCount: number } | { ok: false; error: string; canceled?: boolean }
  >;
  /** Stop a running folder zip started with the same jobId. */
  cancelZipFolder(jobId: string): Promise<void>;

  listFolders(req: ListFoldersRequest): Promise<FolderTreeNode | null>;
  listFiles(req: ListFilesRequest): Promise<FileRecord[]>;
  getFile(req: GetFileRequest): Promise<FileRecord | null>;
  rescan(libraryId: string): Promise<{ ok: boolean; error?: string }>;
  getScanStatus(libraryId: string): Promise<ScanProgress | null>;
  /** Abort an in-progress scan for a library. No-op if nothing is scanning. */
  cancelScan(libraryId: string): Promise<void>;

  bumpVisibleThumbs(libraryId: string, fileIds: number[]): Promise<void>;
  rerenderThumb(libraryId: string, fileId: number): Promise<void>;
  /**
   * Replace a file's thumbnail with the supplied PNG bytes — used by the
   * metadata panel to capture whatever the in-UI viewer is currently showing,
   * so the user's chosen rotation becomes the new thumbnail.
   */
  saveCustomThumbnail(
    libraryId: string,
    fileId: number,
    png: Uint8Array,
    camera?: CameraState | null
  ): Promise<void>;
  /**
   * Tell the main-process queue runner which lighting preset future
   * worker-rendered thumbnails should use. The in-UI viewer applies the
   * change immediately; this keeps background-queue thumbnails consistent.
   */
  setLightingStyle(style: LightingStyle): Promise<void>;
  /**
   * Save a per-file orientation override (or pass null to clear and fall
   * back to the format default). Triggers a high-priority re-render so the
   * grid thumbnail catches up.
   */
  setFileOrientation(
    libraryId: string,
    fileId: number,
    orientation: FileOrientation | null
  ): Promise<void>;

  queryFiles(req: FileQueryRequest): Promise<FileRecord[]>;

  listTags(libraryId: string): Promise<TagWithCount[]>;
  listTagsForFile(libraryId: string, fileId: number): Promise<TagRecord[]>;
  addTagToFile(libraryId: string, fileId: number, tagName: string): Promise<TagRecord>;
  removeTagFromFile(libraryId: string, fileId: number, tagId: number): Promise<void>;
  deleteTag(libraryId: string, tagId: number): Promise<void>;
  /** Add a single tag (created if missing) to every supplied file in one transaction. */
  addTagToFiles(libraryId: string, fileIds: number[], tagName: string): Promise<TagRecord>;
  /** Remove a tag from every supplied file in one transaction. */
  removeTagFromFiles(libraryId: string, fileIds: number[], tagId: number): Promise<void>;
  /** Apply one orientation override (or null to clear) to many files. */
  setFileOrientations(
    libraryId: string,
    fileIds: number[],
    orientation: FileOrientation | null
  ): Promise<void>;
  /** Queue a forced re-render for many files at user-visible priority. */
  rerenderThumbs(libraryId: string, fileIds: number[]): Promise<void>;
  /** Set the same rating (0..5) on many files in one transaction. */
  setFileRatings(libraryId: string, fileIds: number[], rating: number): Promise<void>;
  /** Set (or clear with null) the same color label on many files in one transaction. */
  setFileColorLabels(
    libraryId: string,
    fileIds: number[],
    label: ColorLabel | null
  ): Promise<void>;

  listCollections(libraryId: string): Promise<CollectionWithCount[]>;
  /** Every file in a (global) container, across all libraries. */
  listContainerItems(collectionId: number): Promise<ContainerItem[]>;
  /** Virtual folders of a container (with file counts). */
  listContainerFolders(containerId: number): Promise<ContainerFolder[]>;
  createContainerFolder(
    libraryId: string,
    containerId: number,
    parentId: number | null,
    name: string
  ): Promise<ContainerFolder | null>;
  renameContainerFolder(
    libraryId: string,
    containerId: number,
    folderId: number,
    name: string
  ): Promise<ContainerFolder | null>;
  /** Deletes a folder (and folders inside it); its files go back up one level. */
  deleteContainerFolder(libraryId: string, containerId: number, folderId: number): Promise<void>;
  /** Moves files into a folder (null = top level of the container). Returns how many moved. */
  moveContainerItems(
    libraryId: string,
    containerId: number,
    items: { libraryId: string; relPath: string }[],
    folderId: number | null
  ): Promise<number>;
  /** Zip every file of a container (any library) to <Desktop>/<name>.zip. */
  zipContainerToDesktop(
    collectionId: number
  ): Promise<
    { ok: true; path: string; fileCount: number; skipped: number } | { ok: false; error: string }
  >;
  /** Save libraries, containers, favorites/recent, ratings/labels/notes/tags to a .gamdata file. */
  exportData(local: {
    favorites: string[];
    recent: string[];
  }): Promise<
    | { ok: true; canceled: true }
    | { ok: true; canceled: false; path: string }
    | { ok: false; error: string }
  >;
  /** Ask GitHub whether a newer release than this version exists. */
  checkForUpdates(): Promise<
    | { ok: true; current: string; latest: string | null; upToDate: boolean; url: string }
    | { ok: false; error: string }
  >;
  getAppVersion(): Promise<string>;
  /** Save an image: data = rendered bytes, or null to copy the original file. Shows a Save dialog. */
  saveImageAs(req: {
    libraryId: string;
    fileId: number;
    defaultName: string;
    data: Uint8Array | null;
  }): Promise<
    | { ok: true; canceled: true }
    | { ok: true; canceled: false; path: string }
    | { ok: false; error: string }
  >;
  /** Load a .gamdata file, asking where each library lives on this machine. */
  importData(): Promise<
    | { ok: true; canceled: true }
    | {
        ok: true;
        canceled: false;
        libraries: number;
        containers: number;
        pending: number;
        local: { favorites: string[]; recent: string[] };
      }
    | { ok: false; error: string }
  >;
  createCollection(libraryId: string, name: string): Promise<CollectionRecord>;
  renameCollection(libraryId: string, id: number, name: string): Promise<CollectionRecord | null>;
  deleteCollection(libraryId: string, id: number): Promise<void>;
  addFilesToCollection(libraryId: string, collectionId: number, fileIds: number[]): Promise<void>;
  removeFilesFromCollection(libraryId: string, collectionId: number, fileIds: number[]): Promise<void>;
  createSmartCollection(
    libraryId: string,
    name: string,
    query: import('./smart-query').SmartQuery
  ): Promise<CollectionRecord>;
  updateSmartQuery(
    libraryId: string,
    id: number,
    query: import('./smart-query').SmartQuery
  ): Promise<CollectionRecord | null>;

  /**
   * Rename many files on disk + in the DB atomically (per-file rollback on
   * partial failure). The plan is computed in the renderer from the template
   * preview so the user sees exactly what will happen before they commit.
   */
  batchRename(
    libraryId: string,
    plan: BatchRenameItem[]
  ): Promise<BatchRenameResult>;
  setFileNotes(libraryId: string, fileId: number, notes: string): Promise<void>;
  rebuildThumbCache(libraryId: string): Promise<void>;
  /** Current cache-rebuild progress, or null if no rebuild has run this session. */
  getCacheStatus(libraryId: string): Promise<CacheProgress | null>;
  /** Abort an in-progress cache rebuild: stops the queue and drops pending jobs. */
  cancelCacheRebuild(libraryId: string): Promise<void>;
  purgeOrphanThumbs(libraryId: string): Promise<{ removed: number }>;
  getPreferences(): Promise<import('./preferences').PreferencesFile>;
  setPreferences(prefs: import('./preferences').PreferencesFile): Promise<void>;

  listTagTree(libraryId: string): Promise<TagTreeNode[]>;
  setTagParent(libraryId: string, tagId: number, parentId: number | null): Promise<void>;
  /** Create a tag under the given parent (root if null), returns the new record. */
  createTagUnderParent(libraryId: string, name: string, parentId: number | null): Promise<TagRecord>;

  moveFile(libraryId: string, fileId: number, toParentDir: string): Promise<MoveFileResult>;
  duplicateFile(libraryId: string, fileId: number): Promise<DuplicateFileResult>;
  deleteFile(libraryId: string, fileId: number): Promise<DeleteFileResult>;

  /** Pop a Save dialog, then stream a ZIP of every file in the collection. */
  exportCollectionZip(libraryId: string, collectionId: number): Promise<ExportResult>;
  /** Pop a Save dialog, then render an HTML contact sheet of the supplied files as PDF. */
  exportContactSheet(libraryId: string, fileIds: number[]): Promise<ExportResult>;

  /** Open the per-machine logs directory in the OS file manager. */
  openLogsFolder(): Promise<void>;

  /** Open the OS Trash / Recycle Bin so the user can restore a just-deleted file. */
  openTrash(): Promise<void>;

  /**
   * Pop and execute the most recent undo entry. Returns whether anything was
   * undone — the renderer doesn't need detailed status because failures are
   * already broadcast as library events.
   */
  undo(): Promise<
    | { ok: false; reason: 'empty' }
    | { ok: true; label: string }
    | { ok: false; reason: 'failed'; label: string; error: string }
  >;

  listExternalApps(): Promise<import('./preferences').ExternalAppRegistration[]>;
  /**
   * Pop the OS file-picker so the user chooses an app bundle/executable;
   * returns the registration (or null if canceled). `extensions` is the
   * lowercase list of file extensions this app should handle in the
   * Open-with menu.
   */
  addExternalApp(
    extensions: string[]
  ): Promise<import('./preferences').ExternalAppRegistration | null>;
  removeExternalApp(id: string): Promise<void>;
  setDefaultExternalApp(id: string, ext: string): Promise<void>;
  /**
   * Launch the given file in an external app. `appId === null` means "use the
   * OS default" (Electron `shell.openPath`).
   */
  openWithExternalApp(
    libraryId: string,
    fileId: number,
    appId: string | null,
    profileId?: string | null
  ): Promise<void>;
  /**
   * Write (create or overwrite) a license file next to the files in `parentDir`.
   * `fileName` is a bare file name, never a path.
   */
  writeSidecarLicense(
    libraryId: string,
    parentDir: string,
    fileName: string,
    text: string
  ): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Show this file in Finder/Explorer (per-file equivalent of revealLibrary). */
  revealFile(libraryId: string, fileId: number): Promise<void>;
  startFileDrag(libraryId: string, fileId: number): void;

    /**
   * Shrink the app window into a small always-on-top player (true) or
   * restore its previous size/position/maximized state (false).
   */
  setMiniMode(on: boolean): Promise<void>;
  /** Our own window buttons (Windows / Linux). */
  windowControl(action: 'minimize' | 'maximize' | 'close'): Promise<void>;
    /** Mini player only: pin (true) or unpin (false) the window above other apps. */
  setMiniAlwaysOnTop(on: boolean): Promise<void>;
  /**
   * Subscribe to per-library file events (scan progress + watcher updates).
   * Returns an unsubscribe function.
   */
  onLibraryEvent(handler: (event: LibraryFilesEvent) => void): () => void;
}
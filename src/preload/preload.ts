import type { LocalLyrics, LyricsSaveResult, LyricsSearchResult, LyricsNameSearchResult, TranslateResult } from '@shared/lyrics';
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC, IPC_EVENT } from '@shared/ipc-channels';
import type {
  AddLibraryRequest,
  AddLibraryResult,
  BatchRenameItem,
  BatchRenameResult,
  CacheProgress,
  CameraState,
  CollectionRecord,
  CollectionWithCount,
  ContainerItem,
  DeleteFileResult,
  DuplicateFileResult,
  ExportResult,
  FileQueryRequest,
  FileRecord,
  FolderInfoResult,
  FolderTreeNode,
  GetFileRequest,
  IpcApi,
  LibraryFilesEvent,
  LibrarySummary,
  ListFilesRequest,
  ListFoldersRequest,
  MoveFileResult,
  PickFolderResult,
  RemoveLibraryRequest,
  RemoveLibraryResult,
  RenameFolderRequest,
  RenameFolderResult,
  RenameLibraryRequest,
  RenameLibraryResult,
  RescanFolderResult,
  RevealFolderResult,
  RevealLibraryResult,
  ScanProgress,
  TagRecord,
  TagTreeNode,
  TagWithCount
} from '@shared/types';
import type { LightingStyle } from '@shared/lighting-types';
import type { FileOrientation } from '@shared/orientation';
import type { ColorLabel } from '@shared/ratings';
import type { ExternalAppRegistration, PreferencesFile } from '@shared/preferences';
import type { SmartQuery } from '@shared/smart-query';

const api: IpcApi & {
  listSubtitles: (libraryId: string, fileId: number) => Promise<{ label: string; vtt: string }[]>;
  setTitleBarTheme: (theme: { color: string; symbolColor: string }) => Promise<void>;
  setSmoothFullscreen: (on: boolean) => Promise<void>;
  startMiniDrag: () => void;
  stopMiniDrag: () => void;
  openContextMenu: (req: { x: number; y: number; state: unknown }) => Promise<void>;
  makePlayableVideo: (libraryId: string, fileId: number) => Promise<string | null>;
  getContextMenuInit: () => Promise<{ x: number; y: number; state: unknown } | null>;
  ctxMenuReady: () => Promise<void>;
  ctxMenuAction: (action: unknown) => void;
  closeContextMenu: () => void;
  onContextMenuAction: (handler: (action: unknown) => void) => () => void;
  toolsInfo: (libraryId: string, fileId: number) => Promise<any>;
  toolsPlan: (libraryId: string, fileId: number, opts: unknown) => Promise<any>;
  toolsRun: (jobId: string, libraryId: string, fileId: number, opts: unknown) => Promise<any>;
  toolsCancel: (jobId: string) => Promise<void>;
  toolsReveal: (path: string) => Promise<void>;
  onToolsProgress: (handler: (p: any) => void) => () => void;
  reloadLibrary: (id: string) => Promise<any>;
  setLibraryPath: (id: string) => Promise<any>;
  rcCreate: (name: string) => Promise<any>;
  rcList: () => Promise<any>;
  rcPlace: (req: unknown) => Promise<any>;
  rcMoveFolders: (req: unknown) => Promise<any>;
  rcReveal: () => Promise<void>;
} = {
  pickFolder: () => ipcRenderer.invoke(IPC.pickFolder) as Promise<PickFolderResult>,
  listLibraries: () => ipcRenderer.invoke(IPC.listLibraries) as Promise<LibrarySummary[]>,
  addLibrary: (req: AddLibraryRequest) =>
    ipcRenderer.invoke(IPC.addLibrary, req) as Promise<AddLibraryResult>,
  removeLibrary: (req: RemoveLibraryRequest) =>
    ipcRenderer.invoke(IPC.removeLibrary, req) as Promise<RemoveLibraryResult>,
  renameLibrary: (req: RenameLibraryRequest) =>
    ipcRenderer.invoke(IPC.renameLibrary, req) as Promise<RenameLibraryResult>,
  revealLibrary: (id: string) =>
    ipcRenderer.invoke(IPC.revealLibrary, id) as Promise<RevealLibraryResult>,
  reloadLibrary: (id: string) => ipcRenderer.invoke(IPC.reloadLibrary, id) as Promise<any>,
  setLibraryPath: (id: string) => ipcRenderer.invoke(IPC.setLibraryPath, id) as Promise<any>,
  rcCreate: (name: string) => ipcRenderer.invoke('rc:create', name) as Promise<any>,
  rcList: () => ipcRenderer.invoke('rc:list') as Promise<any>,
  rcPlace: (req: unknown) => ipcRenderer.invoke('rc:place', req) as Promise<any>,
  rcMoveFolders: (req: unknown) => ipcRenderer.invoke('rc:moveFolders', req) as Promise<any>,
  rcReveal: () => ipcRenderer.invoke('rc:reveal') as Promise<void>,

  createFolder: (libraryId: string, parentPath: string) => ipcRenderer.invoke('folders:create', libraryId, parentPath),
  listContainerFolders: (containerId: number) => ipcRenderer.invoke('collections:listFolders', containerId),
  createContainerFolder: (libraryId: string, containerId: number, parentId: number | null, name: string) => ipcRenderer.invoke('collections:createFolder', libraryId, containerId, parentId, name),
  renameContainerFolder: (libraryId: string, containerId: number, folderId: number, name: string) => ipcRenderer.invoke('collections:renameFolder', libraryId, containerId, folderId, name),
  deleteContainerFolder: (libraryId: string, containerId: number, folderId: number) => ipcRenderer.invoke('collections:deleteFolder', libraryId, containerId, folderId),
  moveContainerItems: (libraryId: string, containerId: number, items: { libraryId: string; relPath: string }[], folderId: number | null) => ipcRenderer.invoke('collections:moveItems', libraryId, containerId, items, folderId),
  renameFolder: (req: RenameFolderRequest) =>
    ipcRenderer.invoke(IPC.renameFolder, req) as Promise<RenameFolderResult>,
  revealFolder: (libraryId: string, folderPath: string) =>
    ipcRenderer.invoke(IPC.revealFolder, libraryId, folderPath) as Promise<RevealFolderResult>,
  rescanFolder: (libraryId: string, folderPath: string) =>
    ipcRenderer.invoke(IPC.rescanFolder, libraryId, folderPath) as Promise<RescanFolderResult>,

  getFolderInfo: (libraryId: string, folderPath: string) =>
    ipcRenderer.invoke('folders:getInfo', libraryId, folderPath) as Promise<FolderInfoResult>,
  zipFolderToDesktop: (libraryId: string, folderPath: string, jobId?: string) =>
    ipcRenderer.invoke('folders:zipToDesktop', libraryId, folderPath, jobId) as Promise<
      { ok: true; path: string; fileCount: number } | { ok: false; error: string; canceled?: boolean }
    >,
  cancelZipFolder: (jobId: string) =>
    ipcRenderer.invoke('folders:cancelZip', jobId) as Promise<void>,

  listFolders: (req: ListFoldersRequest) =>
    ipcRenderer.invoke(IPC.listFolders, req) as Promise<FolderTreeNode | null>,
  listFiles: (req: ListFilesRequest) =>
    ipcRenderer.invoke(IPC.listFiles, req) as Promise<FileRecord[]>,
  getFile: (req: GetFileRequest) =>
    ipcRenderer.invoke(IPC.getFile, req) as Promise<FileRecord | null>,
  rescan: (libraryId: string) =>
    ipcRenderer.invoke(IPC.rescan, libraryId) as Promise<{ ok: boolean; error?: string }>,
  getScanStatus: (libraryId: string) =>
    ipcRenderer.invoke(IPC.getScanStatus, libraryId) as Promise<ScanProgress | null>,
  cancelScan: (libraryId: string) =>
    ipcRenderer.invoke(IPC.cancelScan, libraryId) as Promise<void>,

  bumpVisibleThumbs: (libraryId: string, fileIds: number[]) =>
    ipcRenderer.invoke(IPC.bumpVisibleThumbs, libraryId, fileIds) as Promise<void>,
  rerenderThumb: (libraryId: string, fileId: number) =>
    ipcRenderer.invoke(IPC.rerenderThumb, libraryId, fileId) as Promise<void>,
  saveCustomThumbnail: (
    libraryId: string,
    fileId: number,
    png: Uint8Array,
    camera?: CameraState | null
  ) =>
    ipcRenderer.invoke(
      IPC.saveCustomThumbnail,
      libraryId,
      fileId,
      png,
      camera
    ) as Promise<void>,
  setLightingStyle: (style: LightingStyle) =>
    ipcRenderer.invoke(IPC.setLightingStyle, style) as Promise<void>,
  setFileOrientation: (libraryId: string, fileId: number, orientation: FileOrientation | null) =>
    ipcRenderer.invoke(IPC.setFileOrientation, libraryId, fileId, orientation) as Promise<void>,

  queryFiles: (req: FileQueryRequest) =>
    ipcRenderer.invoke(IPC.queryFiles, req) as Promise<FileRecord[]>,

  listTags: (libraryId: string) =>
    ipcRenderer.invoke(IPC.listTags, libraryId) as Promise<TagWithCount[]>,
  listTagsForFile: (libraryId: string, fileId: number) =>
    ipcRenderer.invoke(IPC.listTagsForFile, libraryId, fileId) as Promise<TagRecord[]>,
  addTagToFile: (libraryId: string, fileId: number, tagName: string) =>
    ipcRenderer.invoke(IPC.addTagToFile, libraryId, fileId, tagName) as Promise<TagRecord>,
  removeTagFromFile: (libraryId: string, fileId: number, tagId: number) =>
    ipcRenderer.invoke(IPC.removeTagFromFile, libraryId, fileId, tagId) as Promise<void>,
  deleteTag: (libraryId: string, tagId: number) =>
    ipcRenderer.invoke(IPC.deleteTag, libraryId, tagId) as Promise<void>,
  addTagToFiles: (libraryId: string, fileIds: number[], tagName: string) =>
    ipcRenderer.invoke(IPC.addTagToFiles, libraryId, fileIds, tagName) as Promise<TagRecord>,
  removeTagFromFiles: (libraryId: string, fileIds: number[], tagId: number) =>
    ipcRenderer.invoke(IPC.removeTagFromFiles, libraryId, fileIds, tagId) as Promise<void>,
  setFileOrientations: (libraryId: string, fileIds: number[], orientation: FileOrientation | null) =>
    ipcRenderer.invoke(IPC.setFileOrientations, libraryId, fileIds, orientation) as Promise<void>,
  rerenderThumbs: (libraryId: string, fileIds: number[]) =>
    ipcRenderer.invoke(IPC.rerenderThumbs, libraryId, fileIds) as Promise<void>,
  setFileRatings: (libraryId: string, fileIds: number[], rating: number) =>
    ipcRenderer.invoke(IPC.setFileRatings, libraryId, fileIds, rating) as Promise<void>,
  setFileColorLabels: (libraryId: string, fileIds: number[], label: ColorLabel | null) =>
    ipcRenderer.invoke(IPC.setFileColorLabels, libraryId, fileIds, label) as Promise<void>,

  listCollections: (libraryId: string) =>
    ipcRenderer.invoke(IPC.listCollections, libraryId) as Promise<CollectionWithCount[]>,
  createCollection: (libraryId: string, name: string) =>
    ipcRenderer.invoke(IPC.createCollection, libraryId, name) as Promise<CollectionRecord>,
  renameCollection: (libraryId: string, id: number, name: string) =>
    ipcRenderer.invoke(IPC.renameCollection, libraryId, id, name) as Promise<CollectionRecord | null>,
  deleteCollection: (libraryId: string, id: number) =>
    ipcRenderer.invoke(IPC.deleteCollection, libraryId, id) as Promise<void>,
  addFilesToCollection: (libraryId: string, collectionId: number, fileIds: number[]) =>
    ipcRenderer.invoke(IPC.addFilesToCollection, libraryId, collectionId, fileIds) as Promise<void>,
  removeFilesFromCollection: (libraryId: string, collectionId: number, fileIds: number[]) =>
    ipcRenderer.invoke(IPC.removeFilesFromCollection, libraryId, collectionId, fileIds) as Promise<void>,
  listContainerItems: (collectionId: number) =>
    ipcRenderer.invoke(IPC.listContainerItems, collectionId) as Promise<ContainerItem[]>,
  zipContainerToDesktop: (collectionId: number) =>
    ipcRenderer.invoke(IPC.zipContainerToDesktop, collectionId),
  exportData: (local: { favorites: string[]; recent: string[] }) =>
    ipcRenderer.invoke(IPC.exportData, local),
  importData: () => ipcRenderer.invoke(IPC.importData),
  checkForUpdates: () => ipcRenderer.invoke(IPC.checkForUpdates),
  getAppVersion: () => ipcRenderer.invoke(IPC.getAppVersion) as Promise<string>,
  saveImageAs: (req) => ipcRenderer.invoke(IPC.saveImageAs, req),
  createSmartCollection: (libraryId: string, name: string, query: SmartQuery) =>
    ipcRenderer.invoke(IPC.createSmartCollection, libraryId, name, query) as Promise<CollectionRecord>,
  updateSmartQuery: (libraryId: string, id: number, query: SmartQuery) =>
    ipcRenderer.invoke(IPC.updateSmartQuery, libraryId, id, query) as Promise<CollectionRecord | null>,

  listExternalApps: () =>
    ipcRenderer.invoke(IPC.listExternalApps) as Promise<ExternalAppRegistration[]>,
  addExternalApp: (extensions: string[]) =>
    ipcRenderer.invoke(IPC.addExternalApp, extensions) as Promise<ExternalAppRegistration | null>,
  removeExternalApp: (id: string) =>
    ipcRenderer.invoke(IPC.removeExternalApp, id) as Promise<void>,
  setDefaultExternalApp: (id: string, ext: string) =>
    ipcRenderer.invoke(IPC.setDefaultExternalApp, id, ext) as Promise<void>,
  openWithExternalApp: (
    libraryId: string,
    fileId: number,
    appId: string | null,
    profileId: string | null = null
  ) =>
    ipcRenderer.invoke(
      IPC.openWithExternalApp,
      libraryId,
      fileId,
      appId,
      profileId
    ) as Promise<void>,
  revealFile: (libraryId: string, fileId: number) =>
    ipcRenderer.invoke(IPC.revealFile, libraryId, fileId) as Promise<void>,
  startFileDrag: (libraryId: string, fileId: number) =>
    ipcRenderer.send(IPC.startFileDrag, libraryId, fileId),

batchRename: (libraryId: string, plan: BatchRenameItem[]) =>
    ipcRenderer.invoke(IPC.batchRename, libraryId, plan) as Promise<BatchRenameResult>,
  setFileNotes: (libraryId: string, fileId: number, notes: string) =>
    ipcRenderer.invoke(IPC.setFileNotes, libraryId, fileId, notes) as Promise<void>,
    writeSidecarLicense: (libraryId: string, parentDir: string, fileName: string, text: string) =>
    ipcRenderer.invoke(IPC.writeSidecarLicense, libraryId, parentDir, fileName, text) as Promise<
      { ok: true } | { ok: false; error: string }
    >,
  rebuildThumbCache: (libraryId: string) =>
    ipcRenderer.invoke(IPC.rebuildThumbCache, libraryId) as Promise<void>,
  getCacheStatus: (libraryId: string) =>
    ipcRenderer.invoke(IPC.getCacheStatus, libraryId) as Promise<CacheProgress | null>,
  cancelCacheRebuild: (libraryId: string) =>
    ipcRenderer.invoke(IPC.cancelCacheRebuild, libraryId) as Promise<void>,
  purgeOrphanThumbs: (libraryId: string) =>
    ipcRenderer.invoke(IPC.purgeOrphanThumbs, libraryId) as Promise<{ removed: number }>,
  getPreferences: () => ipcRenderer.invoke(IPC.getPreferences) as Promise<PreferencesFile>,
  setPreferences: (prefs: PreferencesFile) =>
    ipcRenderer.invoke(IPC.setPreferences, prefs) as Promise<void>,

  listTagTree: (libraryId: string) =>
    ipcRenderer.invoke(IPC.listTagTree, libraryId) as Promise<TagTreeNode[]>,
  setTagParent: (libraryId: string, tagId: number, parentId: number | null) =>
    ipcRenderer.invoke(IPC.setTagParent, libraryId, tagId, parentId) as Promise<void>,
  createTagUnderParent: (libraryId: string, name: string, parentId: number | null) =>
    ipcRenderer.invoke(IPC.createTagUnderParent, libraryId, name, parentId) as Promise<TagRecord>,

  moveFile: (libraryId: string, fileId: number, toParentDir: string) =>
    ipcRenderer.invoke(IPC.moveFile, libraryId, fileId, toParentDir) as Promise<MoveFileResult>,
  duplicateFile: (libraryId: string, fileId: number) =>
    ipcRenderer.invoke(IPC.duplicateFile, libraryId, fileId) as Promise<DuplicateFileResult>,
  deleteFile: (libraryId: string, fileId: number) =>
    ipcRenderer.invoke(IPC.deleteFile, libraryId, fileId) as Promise<DeleteFileResult>,

  exportCollectionZip: (libraryId: string, collectionId: number) =>
    ipcRenderer.invoke(IPC.exportCollectionZip, libraryId, collectionId) as Promise<ExportResult>,
  exportContactSheet: (libraryId: string, fileIds: number[]) =>
    ipcRenderer.invoke(IPC.exportContactSheet, libraryId, fileIds) as Promise<ExportResult>,

  openLogsFolder: () => ipcRenderer.invoke(IPC.openLogsFolder) as Promise<void>,
  openTrash: () => ipcRenderer.invoke(IPC.openTrash) as Promise<void>,
  undo: () =>
    ipcRenderer.invoke(IPC.undo) as Promise<
      | { ok: false; reason: 'empty' }
      | { ok: true; label: string }
      | { ok: false; reason: 'failed'; label: string; error: string }
    >,
  makePlayableVideo: (libraryId: string, fileId: number) =>
    ipcRenderer.invoke('video:makePlayable', libraryId, fileId) as Promise<string | null>,
  toolsInfo: (libraryId: string, fileId: number) =>
    ipcRenderer.invoke('tools:info', libraryId, fileId) as Promise<any>,
  toolsPlan: (libraryId: string, fileId: number, opts: unknown) =>
    ipcRenderer.invoke('tools:plan', libraryId, fileId, opts) as Promise<any>,
  toolsRun: (jobId: string, libraryId: string, fileId: number, opts: unknown) =>
    ipcRenderer.invoke('tools:run', jobId, libraryId, fileId, opts) as Promise<any>,
  toolsCancel: (jobId: string) => ipcRenderer.invoke('tools:cancel', jobId) as Promise<void>,
  toolsReveal: (path: string) => ipcRenderer.invoke('tools:reveal', path) as Promise<void>,
  onToolsProgress: (handler: (p: any) => void) => {
    const listener = (_e: IpcRendererEvent, p: unknown) => handler(p);
    ipcRenderer.on('tools:progress', listener);
    return () => {
      ipcRenderer.off('tools:progress', listener);
    };
  },
  setTitleBarTheme: (theme: { color: string; symbolColor: string }) =>
    ipcRenderer.invoke('window:setTitleBarTheme', theme) as Promise<void>,
  windowControl: (action: 'minimize' | 'maximize' | 'close') =>
    ipcRenderer.invoke('window:control', action) as Promise<void>,
  setMiniMode: (on: boolean) =>
    ipcRenderer.invoke('window:setMiniMode', on) as Promise<void>,
  startMiniDrag: () => ipcRenderer.send('window:miniDragStart'),
  stopMiniDrag: () => ipcRenderer.send('window:miniDragStop'),
  setMiniAlwaysOnTop: (on: boolean) =>
    ipcRenderer.invoke('window:setMiniAlwaysOnTop', on) as Promise<void>,
  setSmoothFullscreen: (on: boolean) =>
    ipcRenderer.invoke('window:setSmoothFullscreen', on) as Promise<void>,
  listSubtitles: (libraryId: string, fileId: number) =>
    ipcRenderer.invoke('subtitles:list', libraryId, fileId) as Promise<
      { label: string; vtt: string }[]
    >,
  getLyricsTranslation: (lines: string[]) =>
    ipcRenderer.invoke('lyrics:getTranslation', lines) as Promise<string[] | null>,
  translateLyrics: (lines: string[]) =>
    ipcRenderer.invoke('lyrics:translate', lines) as Promise<TranslateResult>,
  loadLyrics: (libraryId: string, fileId: number) =>
    ipcRenderer.invoke('lyrics:load', libraryId, fileId) as Promise<LocalLyrics | null>,
  searchLyrics: (libraryId: string, fileId: number, duration: number) =>
    ipcRenderer.invoke('lyrics:search', libraryId, fileId, duration) as Promise<LyricsSearchResult>,
  searchLyricsByName: (name: string) =>
    ipcRenderer.invoke('lyrics:searchByName', name) as Promise<LyricsNameSearchResult>,
  saveLyrics: (libraryId: string, fileId: number, text: string) =>
    ipcRenderer.invoke('lyrics:save', libraryId, fileId, text) as Promise<LyricsSaveResult>,
  openContextMenu: (req: { x: number; y: number; state: unknown }) =>
    ipcRenderer.invoke('ctxmenu:open', req) as Promise<void>,
  getContextMenuInit: () =>
    ipcRenderer.invoke('ctxmenu:getInit') as Promise<{ x: number; y: number; state: unknown } | null>,
  ctxMenuReady: () => ipcRenderer.invoke('ctxmenu:ready') as Promise<void>,
  ctxMenuAction: (action: unknown) => ipcRenderer.send('ctxmenu:action', action),
  closeContextMenu: () => ipcRenderer.send('ctxmenu:close'),
  onContextMenuAction: (handler: (action: unknown) => void) => {
    const listener = (_e: IpcRendererEvent, action: unknown) => handler(action);
    ipcRenderer.on('ctxmenu:action', listener);
    return () => {
      ipcRenderer.off('ctxmenu:action', listener);
    };
  },
  onLibraryEvent: (handler: (event: LibraryFilesEvent) => void) => {
    const listener = (_e: IpcRendererEvent, event: LibraryFilesEvent) => handler(event);
    ipcRenderer.on(IPC_EVENT.libraryEvent, listener);
    return () => {
      ipcRenderer.off(IPC_EVENT.libraryEvent, listener);
    };
  }
};

contextBridge.exposeInMainWorld('gam', api);
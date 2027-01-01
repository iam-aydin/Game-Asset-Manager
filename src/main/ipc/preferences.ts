import { BrowserWindow, dialog, ipcMain, nativeImage, shell } from 'electron';
import { app } from 'electron';
import { spawn } from 'node:child_process';
import { basename, extname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { homedir, platform } from 'node:os';
import { IPC } from '@shared/ipc-channels';
import type { ExternalAppRegistration, PreferencesFile } from '@shared/preferences';
import * as store from '@main/preferences/store';
import { getOpenLibrary } from '@main/libraries/manager';
import { thumbFilePath } from '@main/thumb-pool/storage';
import { libraryThumbsDir } from '@main/appdata';
import { purgeOrphanThumbs, cacheRebuilds } from '@main/cache/management';
import { DEFAULT_LOG_LEVEL, openLogsFolder, setLogLevel, scopedLogger } from '@main/logger';
import { runUndo } from '@main/undo/runner';
import { broadcastLibraryEvent } from '@main/events';
import type { CacheProgress } from '@shared/types';


const log = scopedLogger('shell');

/**
 * Tokenize a CLI args template and substitute `{file}` / `{profile}`. Splits
 * on whitespace; quoted segments aren't supported (path arguments with spaces
 * work because we substitute the whole token, not the surrounding chars).
 * When the template is missing or empty, returns just `[file]`.
 */
function buildArgv(template: string | undefined, file: string, profile: string): string[] {
  if (!template || template.trim() === '') return [file];
  return template
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .map((t) => t.replace(/\{file\}/g, file).replace(/\{profile\}/g, profile))
    .filter((t) => t !== ''); // drop empties so a missing {profile} doesn't add a blank arg
}

export function registerPreferencesIpc(): void {
  ipcMain.handle(
    IPC.listExternalApps,
    async (): Promise<ExternalAppRegistration[]> => store.listExternalApps()
  );

  ipcMain.handle(
    IPC.addExternalApp,
    async (event, extensions: string[]): Promise<ExternalAppRegistration | null> => {
      const senderWindow = BrowserWindow.fromWebContents(event.sender);
      // macOS opens .app bundles via openDirectory; Windows/Linux pick .exe / scripts.
      const opts: Electron.OpenDialogOptions =
        platform() === 'darwin'
          ? {
              title: 'Pick an application',
              defaultPath: '/Applications',
              properties: ['openFile', 'treatPackageAsDirectory'],
              filters: [{ name: 'Applications', extensions: ['app'] }]
            }
          : {
              title: 'Pick an application',
              properties: ['openFile']
            };
      const result = senderWindow
        ? await dialog.showOpenDialog(senderWindow, opts)
        : await dialog.showOpenDialog(opts);
      if (result.canceled || result.filePaths.length === 0) return null;
      const appPath = result.filePaths[0];
      const name = basename(appPath, extname(appPath));
      return store.addExternalApp({ name, path: appPath, extensions });
    }
  );

  ipcMain.handle(IPC.removeExternalApp, async (_e, id: string) => {
    store.removeExternalApp(id);
  });

  ipcMain.handle(IPC.setDefaultExternalApp, async (_e, id: string, ext: string) => {
    store.setDefaultExternalApp(id, ext);
  });

  ipcMain.handle(
    IPC.openWithExternalApp,
    async (
      _e,
      libraryId: string,
      fileId: number,
      appId: string | null,
      profileId: string | null = null
    ) => {
      const lib = getOpenLibrary(libraryId);
      if (!lib) return;
      const file = lib.files.getById(fileId);
      if (!file) return;
      const absPath = lib.resolver.toAbsolute(file.relPath);
      if (!existsSync(absPath)) return;
      if (appId === null) {
        await shell.openPath(absPath);
        return;
      }
      const app = store.findExternalApp(appId);
      if (!app) return;
      const profile = profileId
        ? app.profiles?.find((p) => p.id === profileId) ?? null
        : null;
      const args = buildArgv(app.argsTemplate, absPath, profile?.path ?? '');
      if (platform() === 'darwin' && app.path.endsWith('.app')) {
        // `open -a Bundle.app file --args ...` is how you pass through to the
        // bundled executable. When we have a template we use --args; otherwise
        // the original simpler form.
        const baseArgs = ['-a', app.path];
        if (args.length === 1 && args[0] === absPath) {
          spawn('open', [...baseArgs, absPath], { detached: true, stdio: 'ignore' }).unref();
        } else {
          spawn(
            'open',
            [...baseArgs, '--args', ...args],
            { detached: true, stdio: 'ignore' }
          ).unref();
        }
      } else {
        spawn(app.path, args, { detached: true, stdio: 'ignore' }).unref();
      }
    }
  );

  ipcMain.handle(IPC.getPreferences, async (): Promise<PreferencesFile> => store.getAll());

  ipcMain.handle(IPC.setPreferences, async (_e, prefs: PreferencesFile) => {
    if (prefs && prefs.version === 1) {
      store.saveAll(prefs);
      // Apply the saved level immediately so renderer-driven changes don't
      // require a restart to take effect on main-side logs.
      setLogLevel(prefs.logLevel ?? DEFAULT_LOG_LEVEL);
      if (process.platform === 'win32' && app.isPackaged) {
        const on = prefs.launchAtLogin === true;
        app.setLoginItemSettings({
          openAtLogin: on,
          args: on && prefs.openWindowAtLogin !== true ? ['--hidden'] : []
        });
      }
    }
  });

  ipcMain.handle(IPC.openLogsFolder, async (): Promise<void> => {
    await openLogsFolder();
  });

  ipcMain.handle(IPC.openTrash, async (): Promise<void> => {
    // No Electron API exists for "show OS trash". Open the per-platform
    // default location; Windows has no stable user-facing path so we fall
    // back to the shell:RecycleBinFolder URI via explorer.
    const p = platform();
    try {
      if (p === 'darwin') {
        await shell.openPath(join(homedir(), '.Trash'));
      } else if (p === 'win32') {
        spawn('explorer.exe', ['shell:RecycleBinFolder'], { detached: true, stdio: 'ignore' }).unref();
      } else {
        // Most XDG environments use ~/.local/share/Trash/files
        await shell.openPath(join(homedir(), '.local/share/Trash/files'));
      }
    } catch (err) {
      log.warn('openTrash failed', { err: (err as Error).message });
    }
  });

  ipcMain.handle(IPC.undo, async () => runUndo());

  // "Rebuild" now means "clear": stop any running rebuild, forget every thumbnail
  // of this library and delete the cached images. Nothing is re-queued. The
  // current folder / filter list renders its own thumbnails again on demand.
  ipcMain.handle(IPC.rebuildThumbCache, async (_e, libraryId: string) => {
    const lib = getOpenLibrary(libraryId);
    if (!lib) return;
    cacheRebuilds.cancel(lib);
    lib.db.prepare('DELETE FROM thumb_jobs').run();
    lib.db.prepare('DELETE FROM thumb_errors').run();
    lib.thumbnails.deleteAll();
    const dir = libraryThumbsDir(lib.entry.id);
    try {
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
    } catch (err) {
      log.warn('clear thumbnail cache: could not delete images', { err: (err as Error).message });
    }
    broadcastLibraryEvent({ kind: 'files-changed', libraryId });
  });

  ipcMain.handle(IPC.getCacheStatus, async (_e, libraryId: string): Promise<CacheProgress | null> => {
    return cacheRebuilds.getStatus(libraryId);
  });

  ipcMain.handle(IPC.cancelCacheRebuild, async (_e, libraryId: string) => {
    const lib = getOpenLibrary(libraryId);
    if (!lib) return;
    cacheRebuilds.cancel(lib);
  });

  // Forward cache-rebuild progress to every renderer window.
  cacheRebuilds.on('progress', (libraryId: string, progress: CacheProgress) => {
    broadcastLibraryEvent({ kind: 'cache-rebuild-progress', libraryId, progress });
  });
  cacheRebuilds.on('complete', (libraryId: string, progress: CacheProgress) => {
    broadcastLibraryEvent({ kind: 'cache-rebuild-complete', libraryId, progress });
  });

  ipcMain.handle(
    IPC.purgeOrphanThumbs,
    async (_e, libraryId: string): Promise<{ removed: number }> => {
      const lib = getOpenLibrary(libraryId);
      if (!lib) return { removed: 0 };
      return purgeOrphanThumbs(lib);
    }
  );

  ipcMain.handle(IPC.revealFile, async (_e, libraryId: string, fileId: number) => {
    const lib = getOpenLibrary(libraryId);
    if (!lib) return;
    const file = lib.files.getById(fileId);
    if (!file) return;
    const absPath = lib.resolver.toAbsolute(file.relPath);
    if (!existsSync(absPath)) return;
    shell.showItemInFolder(absPath);
  });

  // Native OS file drag - lets the user drag a tile out of the window and
  // drop it onto an external app (Unreal, Unity, Godot, Explorer, ...).
  // Uses ipcMain.on (fire-and-forget), NOT .handle/invoke: startDrag() must
  // begin synchronously while the OS drag gesture from the renderer's
  // dragstart is still live. A Promise round trip risks missing that window.
  ipcMain.on(IPC.startFileDrag, (e, libraryId: string, fileId: number) => {
    try {
      const lib = getOpenLibrary(libraryId);
      if (!lib) {
        log.warn('startFileDrag: library not open', { libraryId });
        return;
      }
      const file = lib.files.getById(fileId);
      if (!file) {
        log.warn('startFileDrag: file not found', { libraryId, fileId });
        return;
      }
      const absPath = lib.resolver.toAbsolute(file.relPath);
      if (!existsSync(absPath)) {
        log.warn('startFileDrag: file missing on disk', { absPath });
        return;
      }

      const thumbPath = thumbFilePath(libraryThumbsDir(lib.entry.id), fileId);
      let icon = existsSync(thumbPath)
        ? nativeImage.createFromPath(thumbPath)
        : nativeImage.createEmpty();
      if (icon.isEmpty()) {
        icon = nativeImage.createFromPath(join(app.getAppPath(), 'build', 'icon.png'));
      }
      if (icon.isEmpty()) {
        icon = nativeImage.createFromBuffer(Buffer.alloc(16 * 16 * 4), { width: 16, height: 16 });
      }

      e.sender.startDrag({ file: absPath, icon });
      log.info('startFileDrag: drag started', { absPath });
    } catch (err) {
      log.error('startFileDrag: threw', { err: (err as Error).message });
    }
  });
}
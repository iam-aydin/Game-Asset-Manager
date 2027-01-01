import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { scopedLogger } from '@main/logger';

const log = scopedLogger('tray');

let tray: Tray | null = null;

function iconPath(): string | null {
  // build/icon.png is not packed into the app, so look next to it and in resources.
  const candidates = [
    join(process.resourcesPath ?? '', 'icon.png'),
    join(app.getAppPath(), 'build', 'icon.png'),
    join(app.getAppPath(), 'resources', 'icon.png')
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

export function createTray(opts: { show: () => void; quit: () => void }): void {
  if (tray) return;
  try {
    const p = iconPath();
    const img = p ? nativeImage.createFromPath(p).resize({ width: 16, height: 16 }) : nativeImage.createEmpty();
    tray = new Tray(img);
    tray.setToolTip('Game Asset Manager');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open Game Asset Manager', click: opts.show },
        { type: 'separator' },
        { label: 'Quit', click: opts.quit }
      ])
    );
    tray.on('click', opts.show);
    tray.on('double-click', opts.show);
  } catch (err) {
    log.warn('tray failed to start', { error: String(err) });
  }
}

export function destroyTray(): void {
  tray?.destroy();
  tray = null;
}

export function hasTray(): boolean {
  return tray !== null && !tray.isDestroyed();
}

export function windowsOf(): BrowserWindow[] {
  return BrowserWindow.getAllWindows();
}

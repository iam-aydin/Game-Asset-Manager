// English translations of lyrics, kept in the app's own data folder. Song files are never touched.
import { app, ipcMain, net } from 'electron';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { scopedLogger } from '@main/logger';
import type { TranslateResult } from '@shared/lyrics';

const log = scopedLogger('lyrics-translate');

interface Store {
  /** Keyed by a hash of the original lines, so renaming or moving a song keeps it. */
  songs: Record<string, string[]>;
}

const storePath = (): string => join(app.getPath('userData'), 'lyrics-translations.json');

const hash = (lines: string[]): string => createHash('sha1').update(lines.join('\n')).digest('hex');

async function load(): Promise<Store> {
  try {
    const data = JSON.parse(await fs.readFile(storePath(), 'utf8')) as Store;
    return { songs: data.songs ?? {} };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { songs: {} };
    throw err; // a damaged file must not be overwritten with an empty one
  }
}

// One change at a time, so two saves cannot overwrite each other.
let queue: Promise<unknown> = Promise.resolve();

function update(change: (s: Store) => void): Promise<void> {
  const run = queue.then(async () => {
    const store = await load();
    change(store);
    const tmp = `${storePath()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(store), 'utf8');
    await fs.rename(tmp, storePath());
  });
  queue = run.catch(() => undefined);
  return run;
}

// Google Translate's public web endpoint: no account or key, but unofficial, so it may
// change or refuse requests.
async function ask(text: string): Promise<string> {
  const res = await net.fetch('https://translate.googleapis.com/translate_a/single', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client: 'gtx', sl: 'auto', tl: 'en', dt: 't', q: text }).toString(),
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as [[string, string][]];
  return json[0].map((part) => part[0] ?? '').join('');
}

/** Translates line by line, sending lines together in batches to keep requests few. */
async function toEnglish(lines: string[]): Promise<string[]> {
  const batches: string[][] = [[]];
  let size = 0;
  for (const line of lines) {
    if (size + line.length > 1500 && batches[batches.length - 1].length) {
      batches.push([]);
      size = 0;
    }
    batches[batches.length - 1].push(line);
    size += line.length + 1;
  }
  const out: string[] = [];
  for (const batch of batches) {
    let done = (await ask(batch.join('\n'))).split('\n');
    // Lines got merged or split: redo this batch one at a time so they stay in step.
    if (done.length !== batch.length) {
      done = [];
      for (const line of batch) done.push(await ask(line));
    }
    out.push(...done.map((l) => l.trim()));
  }
  return out;
}

export function registerLyricsTranslateIpc(): void {
  ipcMain.handle('lyrics:getTranslation', async (_e, lines: string[]) => {
    try {
      return (await load()).songs[hash(lines)] ?? null;
    } catch (err) {
      log.warn('could not read translations', { error: String(err) });
      return null;
    }
  });

  ipcMain.handle('lyrics:translate', async (_e, lines: string[]): Promise<TranslateResult> => {
    let translated: string[];
    try {
      const done = await toEnglish(lines.filter((l) => l.trim()));
      let next = 0;
      translated = lines.map((l) => (l.trim() ? (done[next++] ?? '') : ''));
    } catch (err) {
      log.warn('translation failed', { error: String(err) });
      return { error: 'Could not translate right now' };
    }
    try {
      await update((s) => {
        s.songs[hash(lines)] = translated;
      });
    } catch (err) {
      log.warn('could not save translation', { error: String(err) });
    }
    return { lines: translated };
  });
}

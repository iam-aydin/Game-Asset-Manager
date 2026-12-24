import { ipcMain, net } from 'electron';
import { promises as fs } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { parseFile } from 'music-metadata';
import { scopedLogger } from '@main/logger';
import { getOpenLibrary } from '@main/libraries/manager';
import { registerLyricsTranslateIpc } from './lyrics-translate';
import { canEmbed, readTagLyrics, writeTagLyrics } from '@main/lyrics/tags';
import { isTimed } from '@shared/lyrics';
import type {
  LocalLyrics,
  LyricsHit,
  LyricsNameSearchResult,
  LyricsMatch,
  LyricsSaveResult,
  LyricsSearchResult
} from '@shared/lyrics';

const log = scopedLogger('lyrics');
const API = 'https://lrclib.net/api/search';

/** Same lookup the wh3d-file:// protocol handler uses (asset-protocols.ts). */
function resolveFilePath(libraryId: string, fileId: number): string | null {
  const lib = getOpenLibrary(libraryId);
  if (!lib) return null;
  const id = fileId >= 1000000000 ? fileId % 1000000000 : fileId;
  const file = lib.files.getById(id);
  return file ? lib.resolver.toAbsolute(file.relPath) : null;
}

const lrcPath = (audio: string): string =>
  join(dirname(audio), `${basename(audio, extname(audio))}.lrc`);

async function readLrcFile(audio: string): Promise<string | null> {
  try {
    const buf = await fs.readFile(lrcPath(audio));
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      text = new TextDecoder('windows-1252').decode(buf);
    }
    return text.replace(/^\uFEFF/, '').trim() || null;
  } catch {
    return null;
  }
}

async function readEmbedded(audio: string): Promise<string | null> {
  const ext = extname(audio).toLowerCase();
  if (canEmbed(ext)) {
    try {
      const own = readTagLyrics(await fs.readFile(audio), ext);
      if (own) return own;
    } catch {
      /* unusual tag layout: let music-metadata try */
    }
  }
  try {
    const meta = await parseFile(audio, { skipCovers: true });
    // Depending on the version, entries are strings or { text } objects.
    for (const l of (meta.common.lyrics ?? []) as unknown[]) {
      const text = typeof l === 'string' ? l : (l as { text?: string })?.text;
      if (text?.trim()) return text.trim();
    }
  } catch {
    /* no readable tags */
  }
  return null;
}

/** Timed lyrics win over plain ones; a .lrc file wins over tags. */
async function loadLocal(audio: string): Promise<LocalLyrics | null> {
  const file = await readLrcFile(audio);
  if (file && isTimed(file)) return { text: file, from: 'lrc-file' };
  const tag = await readEmbedded(audio);
  if (tag) return { text: tag, from: 'embedded' };
  return file ? { text: file, from: 'lrc-file' } : null;
}

// ---- online -------------------------------------------------------------------

/** Title without extras such as "(Live)" or "- 2023 Remaster". */
const cleanTitle = (s: string): string =>
  s
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s[-\u2013]\s[^-\u2013]*\b(remaster(ed)?|version|edit|mix|mono|stereo)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim() || s;

const simple = (s: string): string =>
  cleanTitle(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Words in any order, so "Waits, Tom" matches "Tom Waits". */
const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

function sameArtist(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)].sort((p, q) => p.length - q.length);
  return x.length > 0 && x.every((w) => y.includes(w));
}

const latin = (s: string): boolean => /\p{Script=Latin}/u.test(s);

/** Title and artist from the tags, else guessed from "01 - Artist - Title.mp3". */
async function describe(audio: string): Promise<{ title: string; artist: string }> {
  let title = '';
  let artist = '';
  try {
    const meta = await parseFile(audio, { skipCovers: true });
    title = meta.common.title ?? '';
    artist = meta.common.artist ?? '';
  } catch {
    /* no tags */
  }
  if (!title) {
    const name = basename(audio, extname(audio))
      .replace(/_/g, ' ')
      .replace(/^\d{1,3}[.\s-]+/, '');
    const parts = name.split(' - ');
    title = parts.length > 1 ? parts.slice(1).join(' - ') : name;
    if (parts.length > 1 && !artist) artist = parts[0];
  }
  return { title: title.trim(), artist: artist.trim() };
}

interface ApiTrack {
  id: number;
  trackName: string;
  artistName: string;
  duration: number;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

async function query(params: Record<string, string>): Promise<ApiTrack[]> {
  const res = await net.fetch(`${API}?${new URLSearchParams(params)}`, {
    headers: {
      'User-Agent': 'GameAssetManager (https://github.com/iam-aydin/Game-Asset-Manager)'
    },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as ApiTrack[];
}

/**
 * The best result that is believably this song, or null. It gets written into the file
 * without asking, so a different title or a clearly different length is never accepted.
 */
function pickBest(
  rows: ApiTrack[],
  title: string,
  artist: string,
  duration: number
): LyricsMatch | null {
  const want = simple(title);
  const ranked = rows.flatMap((r) => {
    const synced = !!r.syncedLyrics && isTimed(r.syncedLyrics);
    const text = synced ? r.syncedLyrics! : r.plainLyrics?.trim();
    const got = simple(r.trackName);
    const gap = duration > 0 ? Math.abs(r.duration - duration) : 0;
    const exact = got === want;
    const by = !artist || sameArtist(artist, r.artistName);
    // Japanese songs are often listed once in kana / kanji and once in romaji.
    const otherScript = !!artist && latin(artist) !== latin(r.artistName);
    const believable =
      gap <= 5 &&
      !!got &&
      (by
        ? exact || got.includes(want) || want.includes(got)
        : otherScript && exact && gap <= 2);
    if (!text || !believable) return [];
    // lower is better: timed, then same artist, then same title, then closest length
    const rank = [synced ? 0 : 1, by ? 0 : 1, exact ? 0 : 1, gap];
    return [{ rank, match: { text, synced } }];
  });
  ranked.sort((a, b) => {
    const i = a.rank.findIndex((v, k) => v !== b.rank[k]);
    return i < 0 ? 0 : a.rank[i] - b.rank[i];
  });
  return ranked[0]?.match ?? null;
}

async function searchOnline(audio: string, duration: number): Promise<LyricsSearchResult> {
  const info = await describe(audio);
  const title = cleanTitle(info.title);
  const { artist } = info;
  const rows = await query(
    artist ? { track_name: title, artist_name: artist } : { track_name: title }
  );
  let match = pickBest(rows, title, artist, duration);
  // Nothing usable or only untimed: try the looser keyword search as well.
  if (!match?.synced) {
    const more = await query({ q: `${artist} ${title}`.trim() });
    match = pickBest([...rows, ...more], title, artist, duration);
  }
  return { match };
}

/** Persian text is often typed or tagged with the Arabic forms of these two letters. */
const persian = (s: string): string => s.replace(/\u064A/g, '\u06CC').replace(/\u0643/g, '\u06A9');

/** Everything LRCLIB has for a typed name. Not filtered: the user picks the right one. */
async function searchByName(name: string): Promise<LyricsHit[]> {
  const variants = new Set([name, persian(name), persian(name).replace(/\u200C/g, ' ')]);
  const rows: ApiTrack[] = [];
  for (const q of variants) rows.push(...(await query({ q })));
  const unique = new Map(rows.map((r) => [r.id, r]));
  return [...unique.values()]
    .flatMap((r) => {
      const synced = !!r.syncedLyrics && isTimed(r.syncedLyrics);
      const text = synced ? r.syncedLyrics! : r.plainLyrics?.trim();
      if (!text) return [];
      const { id, trackName: title, artistName: artist, duration } = r;
      return [{ id, title, artist, duration, text, synced }];
    })
    .slice(0, 30);
}

// ---- saving -------------------------------------------------------------------

/** Writes through a hidden temp file (the folder watcher skips dot files). */
async function replaceFile(path: string, data: Buffer): Promise<void> {
  const tmp = join(dirname(path), `.${basename(path)}.lyrics-tmp`);
  try {
    await fs.writeFile(tmp, data, { flag: 'wx' });
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(tmp, path);
        return;
      } catch (err) {
        if (attempt >= 4) throw err; // Windows: another program holds the file
        await new Promise((r) => setTimeout(r, 200));
      }
    }
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

async function save(audio: string, text: string): Promise<LyricsSaveResult> {
  const current = await loadLocal(audio);
  if (current && (isTimed(current.text) || !isTimed(text))) return { where: 'kept' };

  const ext = extname(audio).toLowerCase();
  if (canEmbed(ext)) {
    try {
      await replaceFile(audio, writeTagLyrics(await fs.readFile(audio), ext, text));
      return { where: 'embedded' };
    } catch (err) {
      log.warn('could not write lyrics into the file', { error: String(err) });
    }
  }
  try {
    // 'wx': never overwrite a .lrc the user already has
    await fs.writeFile(lrcPath(audio), text, { encoding: 'utf8', flag: 'wx' });
    return { where: 'lrc-file' };
  } catch (err) {
    log.warn('could not write .lrc file', { error: String(err) });
    return { where: 'failed' };
  }
}

export function registerLyricsIpc(): void {
  registerLyricsTranslateIpc();
  ipcMain.handle('lyrics:load', async (_e, libraryId: string, fileId: number) => {
    const audio = resolveFilePath(libraryId, fileId);
    return audio ? loadLocal(audio) : null;
  });

  ipcMain.handle(
    'lyrics:search',
    async (_e, libraryId: string, fileId: number, duration: number): Promise<LyricsSearchResult> => {
      const audio = resolveFilePath(libraryId, fileId);
      if (!audio) return { match: null, error: 'File not found' };
      try {
        return await searchOnline(audio, duration);
      } catch (err) {
        log.warn('lyrics search failed', { error: String(err) });
        return { match: null, error: 'Could not reach LRCLIB' };
      }
    }
  );

  ipcMain.handle('lyrics:searchByName', async (_e, name: string): Promise<LyricsNameSearchResult> => {
    const q = typeof name === 'string' ? name.trim().slice(0, 200) : '';
    if (!q) return { hits: [] };
    try {
      return { hits: await searchByName(q) };
    } catch (err) {
      log.warn('lyrics search failed', { error: String(err) });
      return { hits: [], error: 'Could not reach LRCLIB' };
    }
  });

  ipcMain.handle(
    'lyrics:save',
    async (_e, libraryId: string, fileId: number, text: string): Promise<LyricsSaveResult> => {
      const audio = resolveFilePath(libraryId, fileId);
      if (!audio || typeof text !== 'string' || !text || text.length > 200_000) {
        return { where: 'failed' };
      }
      return save(audio, text);
    }
  );
}

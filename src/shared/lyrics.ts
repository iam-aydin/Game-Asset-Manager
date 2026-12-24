// Lyrics types and LRC parsing, shared by the main process and the player.

export interface LyricLine {
  /** Seconds from the start of the song. */
  time: number;
  text: string;
}

export interface LocalLyrics {
  /** Raw text: LRC when timed, otherwise plain lines. */
  text: string;
  from: 'lrc-file' | 'embedded';
}

export interface LyricsMatch {
  text: string;
  synced: boolean;
}

export interface LyricsSearchResult {
  /** The best result for this song, picked automatically. */
  match: LyricsMatch | null;
  error?: string;
}

/** One result of a search by a name the user typed. */
export interface LyricsHit extends LyricsMatch {
  id: number;
  title: string;
  artist: string;
  duration: number;
}

export interface LyricsNameSearchResult {
  hits: LyricsHit[];
  error?: string;
}

export interface LyricsSaveResult {
  /** 'kept' = the file already had lyrics at least as good, so nothing was written. */
  where: 'embedded' | 'lrc-file' | 'kept' | 'failed';
}

const STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

/** Timed lines sorted by time. Returns an empty list when the text has no timestamps. */
export function parseLrc(text: string): LyricLine[] {
  const offset = Number(/\[offset:\s*([+-]?\d+)\s*\]/i.exec(text)?.[1] ?? 0) / 1000;
  const out: LyricLine[] = [];
  for (const raw of text.split(/\r?\n|\r/)) {
    const stamps: number[] = [];
    let end = 0;
    STAMP.lastIndex = 0;
    let m: RegExpExecArray | null;
    // Only timestamps at the start of the line count.
    while ((m = STAMP.exec(raw)) && raw.slice(end, m.index).trim() === '') {
      stamps.push(Number(m[1]) * 60 + Number(m[2]) + Number(`0.${m[3] ?? 0}`));
      end = STAMP.lastIndex;
    }
    if (stamps.length === 0) continue;
    const line = raw.slice(end).replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').trim();
    for (const t of stamps) out.push({ time: Math.max(0, t - offset), text: line });
  }
  return out.sort((a, b) => a.time - b.time);
}

export const isTimed = (text: string): boolean => parseLrc(text).length > 0;

/** Index of the line being sung at `time`, or -1 before the first line. */
export function activeLine(lines: LyricLine[], time: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= time + 0.05) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

export interface TranslateResult {
  lines?: string[];
  error?: string;
}

/** The lines as shown on screen. A translation is a list in this same order. */
export function sourceLines(text: string): string[] {
  const timed = parseLrc(text);
  return timed.length ? timed.map((l) => l.text) : text.split(/\r?\n|\r/).map((l) => l.trim());
}

const COMMON_ENGLISH = new Set(
  ('the a an and or but if of to in on at for with from by is am are was were be been ' +
    'i you he she it we they me my your his her our their them us this that these those ' +
    'not no do dont don can cant will just so all as what when where who how why now ' +
    'im ive ill its youre like know got get go up out down there here one')
    .split(' ')
);

/** Whether to offer a translation: another writing system, or few everyday English words. */
export function isForeign(text: string): boolean {
  const plain = text.replace(/\[[^\]]*\]/g, ' ').toLowerCase();
  const letters = plain.match(/\p{L}/gu) ?? [];
  const other = letters.filter((c) => !/\p{Script=Latin}/u.test(c)).length;
  if (letters.length && other / letters.length > 0.1) return true;
  const words = plain.replace(/['\u2019]/g, '').match(/\p{L}+/gu) ?? [];
  if (words.length < 12) return false;
  return words.filter((w) => COMMON_ENGLISH.has(w)).length / words.length < 0.18;
}

// Reads and writes lyrics inside MP3 (ID3v2 USLT) and FLAC (Vorbis LYRICS) files.
// Only the lyrics entry changes: audio, cover art and other tags are copied byte for byte.
// Anything unusual throws, and the caller saves a .lrc file instead.

const synchsafe = (b: Buffer, o: number): number => {
  if ((b[o] | b[o + 1] | b[o + 2] | b[o + 3]) & 0x80) throw new Error('bad synchsafe size');
  return (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];
};

const toSynchsafe = (n: number): Buffer =>
  Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);

// ---- MP3 ----------------------------------------------------------------------

interface Id3 {
  version: 3 | 4;
  frames: { id: string; raw: Buffer }[];
  /** Offset where the audio starts. */
  audioStart: number;
}

function parseId3(b: Buffer): Id3 {
  if (b.length < 10 || b.toString('latin1', 0, 3) !== 'ID3') {
    // No tag yet: the file must start with an MPEG frame.
    if (b.length < 2 || b[0] !== 0xff || (b[1] & 0xe0) !== 0xe0) throw new Error('not an MP3');
    return { version: 3, frames: [], audioStart: 0 };
  }
  const version = b[3];
  if (version !== 3 && version !== 4) throw new Error('unsupported ID3 version');
  if (b[5] !== 0) throw new Error('unsupported ID3 flags');
  const end = 10 + synchsafe(b, 6);
  if (end > b.length) throw new Error('truncated ID3 tag');
  const frames: Id3['frames'] = [];
  let p = 10;
  while (p + 10 <= end && b[p] !== 0) {
    const id = b.toString('latin1', p, p + 4);
    const size = version === 4 ? synchsafe(b, p + 4) : b.readUInt32BE(p + 4);
    if (!/^[A-Z0-9]{4}$/.test(id) || p + 10 + size > end) throw new Error('bad ID3 frame');
    frames.push({ id, raw: b.subarray(p, p + 10 + size) });
    p += 10 + size;
  }
  return { version, frames, audioStart: end };
}

function decodeText(b: Buffer, enc: number): string {
  if (enc === 0) return b.toString('latin1');
  if (enc === 3) return b.toString('utf8');
  const be = enc === 2 || (b[0] === 0xfe && b[1] === 0xff);
  const body = (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff) ? b.subarray(2) : b;
  const even = Buffer.from(body.subarray(0, body.length & ~1));
  return (be ? even.swap16() : even).toString('utf16le');
}

function readMp3(b: Buffer): string | null {
  for (const f of parseId3(b).frames) {
    if (f.id !== 'USLT' || f.raw.readUInt16BE(8) !== 0) continue;
    const body = f.raw.subarray(10);
    const enc = body[0];
    const wide = enc === 1 || enc === 2;
    let p = 4; // encoding + 3 letter language
    // skip the description and its terminator
    if (wide) {
      while (p + 1 < body.length && (body[p] || body[p + 1])) p += 2;
      p += 2;
    } else {
      while (p < body.length && body[p]) p += 1;
      p += 1;
    }
    const text = decodeText(body.subarray(p), enc).replace(/\0+$/, '').trim();
    if (text) return text;
  }
  return null;
}

function writeMp3(b: Buffer, lyrics: string): Buffer {
  const tag = parseId3(b);
  const bom = Buffer.from([0xff, 0xfe]);
  const body = Buffer.concat([
    Buffer.from([1]), // UTF-16, valid in both 2.3 and 2.4
    Buffer.from('eng', 'latin1'),
    bom,
    Buffer.from([0, 0]), // empty description
    bom,
    Buffer.from(lyrics, 'utf16le')
  ]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(body.length);
  const uslt = Buffer.concat([
    Buffer.from('USLT', 'latin1'),
    tag.version === 4 ? toSynchsafe(body.length) : size,
    Buffer.from([0, 0]),
    body
  ]);
  const content = Buffer.concat([
    ...tag.frames.filter((f) => f.id !== 'USLT').map((f) => f.raw),
    uslt,
    Buffer.alloc(1024) // padding
  ]);
  return Buffer.concat([
    Buffer.from('ID3', 'latin1'),
    Buffer.from([tag.version, 0, 0]),
    toSynchsafe(content.length),
    content,
    b.subarray(tag.audioStart)
  ]);
}

// ---- FLAC ---------------------------------------------------------------------

interface Block {
  type: number;
  data: Buffer;
}

function parseFlac(b: Buffer): { blocks: Block[]; audioStart: number } {
  if (b.toString('latin1', 0, 4) !== 'fLaC') throw new Error('not a plain FLAC file');
  const blocks: Block[] = [];
  let p = 4;
  for (;;) {
    if (p + 4 > b.length) throw new Error('truncated FLAC');
    const last = (b[p] & 0x80) !== 0;
    const type = b[p] & 0x7f;
    const len = b.readUIntBE(p + 1, 3);
    if (p + 4 + len > b.length) throw new Error('truncated FLAC');
    blocks.push({ type, data: b.subarray(p + 4, p + 4 + len) });
    p += 4 + len;
    if (last) return { blocks, audioStart: p };
  }
}

function parseComments(d: Buffer): { vendor: Buffer; entries: Buffer[] } {
  const vlen = d.readUInt32LE(0);
  const vendor = d.subarray(4, 4 + vlen);
  let p = 4 + vlen;
  const count = d.readUInt32LE(p);
  p += 4;
  const entries: Buffer[] = [];
  for (let i = 0; i < count; i++) {
    const len = d.readUInt32LE(p);
    if (p + 4 + len > d.length) throw new Error('bad Vorbis comment');
    entries.push(d.subarray(p + 4, p + 4 + len));
    p += 4 + len;
  }
  return { vendor, entries };
}

const LYRIC_KEY = /^(lyrics|unsyncedlyrics)=/i;

function readFlac(b: Buffer): string | null {
  const vc = parseFlac(b).blocks.find((x) => x.type === 4);
  if (!vc) return null;
  for (const e of parseComments(vc.data).entries) {
    const s = e.toString('utf8');
    if (LYRIC_KEY.test(s)) return s.slice(s.indexOf('=') + 1).trim() || null;
  }
  return null;
}

const le32 = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};

function writeFlac(b: Buffer, lyrics: string): Buffer {
  const { blocks, audioStart } = parseFlac(b);
  const old = blocks.find((x) => x.type === 4);
  const { vendor, entries } = old
    ? parseComments(old.data)
    : { vendor: Buffer.from('GameAssetManager'), entries: [] as Buffer[] };
  const kept = entries.filter((e) => !LYRIC_KEY.test(e.toString('utf8')));
  kept.push(Buffer.from(`LYRICS=${lyrics}`, 'utf8'));
  const comment: Block = {
    type: 4,
    data: Buffer.concat([
      le32(vendor.length),
      vendor,
      le32(kept.length),
      ...kept.flatMap((e) => [le32(e.length), e])
    ])
  };
  const next = blocks.filter((x) => x.type !== 1 && x.type !== 4); // drop old padding
  next.splice(1, 0, comment); // STREAMINFO must stay first
  next.push({ type: 1, data: Buffer.alloc(4096) });
  const out: Buffer[] = [Buffer.from('fLaC', 'latin1')];
  next.forEach((x, i) => {
    const head = Buffer.alloc(4);
    head[0] = x.type | (i === next.length - 1 ? 0x80 : 0);
    head.writeUIntBE(x.data.length, 1, 3);
    out.push(head, x.data);
  });
  out.push(b.subarray(audioStart));
  return Buffer.concat(out);
}

// ---- public -------------------------------------------------------------------

export const canEmbed = (ext: string): boolean => ext === '.mp3' || ext === '.flac';

export const readTagLyrics = (file: Buffer, ext: string): string | null =>
  ext === '.mp3' ? readMp3(file) : readFlac(file);

export const writeTagLyrics = (file: Buffer, ext: string, lyrics: string): Buffer =>
  ext === '.mp3' ? writeMp3(file, lyrics) : writeFlac(file, lyrics);

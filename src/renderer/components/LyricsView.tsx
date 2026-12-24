import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLyricsFont } from '../util/lyrics-font';
import { activeLine, isForeign, parseLrc, sourceLines } from '@shared/lyrics';
import type { LyricsHit, LyricsSaveResult } from '@shared/lyrics';

interface Props {
  libraryId: string;
  fileId: number;
  currentTime: number;
  duration: number;
  onSeek: (seconds: number) => void;
  /** Fullscreen: blur edge to edge, with no rounded corners. */
  edgeToEdge?: boolean;
  /** Height kept clear at the bottom for the player bar floating over the view. */
  bottomSpace?: number;
}

type Status = 'loading' | 'none' | 'ready' | 'searching';

/** How long auto-scroll waits after the user scrolls by hand. */
const MANUAL_SCROLL_MS = 3000;

/** How much of the way to the next line is crept while a line plays. Lower = slower glide. */
const GLIDE = 0.4;

const SAVED_NOTE: Record<LyricsSaveResult['where'], string> = {
  embedded: 'Saved into the song file',
  'lrc-file': 'Saved as a .lrc file next to the song',
  kept: '',
  failed: 'Could not save these lyrics'
};

const pill: React.CSSProperties = {
  border: '1px solid rgba(255,255,255,0.25)',
  background: 'rgba(0,0,0,0.45)',
  color: '#fff',
  borderRadius: 999,
  padding: '4px 12px',
  font: 'inherit',
  fontSize: 13,
  cursor: 'pointer'
};

const button: React.CSSProperties = {
  border: '1px solid rgba(255,255,255,0.25)',
  background: 'rgba(255,255,255,0.12)',
  color: '#fff',
  borderRadius: 999,
  padding: '6px 14px',
  font: 'inherit',
  fontSize: 17,
  cursor: 'pointer'
};

type Mode = 'original' | 'translated' | 'both';
const NEXT_MODE: Record<Mode, Mode> = { both: 'original', original: 'translated', translated: 'both' };
const MODE_LABEL: Record<Mode, string> = { both: 'Both', original: 'Original', translated: 'Translated' };

/** Lyrics over the blurred, still moving visualizer. Fills the player stage. */
export function LyricsView({ libraryId, fileId, currentTime, duration, onSeek, edgeToEdge, bottomSpace = 0 }: Props) {
  const lyricsFont = useLyricsFont();
  const [status, setStatus] = useState<Status>('loading');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [translation, setTranslation] = useState<string[] | null>(null);
  const [translating, setTranslating] = useState(false);
  const [mode, setMode] = useState<Mode>(() => {
    const saved = localStorage.getItem('gam:lyricsMode');
    return saved === 'original' || saved === 'translated' ? saved : 'both';
  });
  const boxRef = useRef<HTMLDivElement | null>(null);
  const manualUntil = useRef(0);
  const contentRef = useRef<HTMLDivElement | null>(null);
  // "Look deeper": search by a typed name, then preview a result before saving it.
  const [notFound, setNotFound] = useState(false);
  const [deeper, setDeeper] = useState(false);
  const [name, setName] = useState('');
  const [hits, setHits] = useState<LyricsHit[] | null>(null);
  const [looking, setLooking] = useState(false);
  /** Set while previewing: the lyrics the song had before. */
  const [before, setBefore] = useState<string | null>(null);
  // Ignore answers that arrive after the song changed or the view closed.
  const alive = useRef(0);

  const lines = useMemo(() => parseLrc(text), [text]);
  const active = activeLine(lines, currentTime);
  const shown = translation ? mode : 'original';

  useEffect(() => {
    let current = true;
    setTranslation(null);
    setTranslating(false);
    if (text) {
      void window.gam
        .getLyricsTranslation(sourceLines(text))
        .then((t) => current && setTranslation(t));
    }
    return () => {
      current = false;
    };
  }, [text]);

  const foreign = useMemo(() => isForeign(text), [text]);

  const translate = async () => {
    const seq = alive.current;
    setTranslating(true);
    setNote('');
    const res = await window.gam
      .translateLyrics(sourceLines(text))
      .catch(() => ({ lines: undefined, error: 'Could not translate right now' }));
    if (alive.current !== seq) return;
    setTranslating(false);
    if (res.lines) setTranslation(res.lines);
    else setNote(res.error ?? '');
  };

  const cycleMode = () => {
    const next = NEXT_MODE[mode];
    localStorage.setItem('gam:lyricsMode', next);
    setMode(next);
  };

  useEffect(() => {
    const seq = ++alive.current;
    setStatus('loading');
    setText('');
    setNote('');
    setNotFound(false);
    setDeeper(false);
    setName('');
    setHits(null);
    setLooking(false);
    setBefore(null);
    void window.gam
      .loadLyrics(libraryId, fileId)
      .catch(() => null)
      .then((found) => {
        if (alive.current !== seq) return;
        setText(found?.text ?? '');
        setStatus(found ? 'ready' : 'none');
      });
    return () => {
      alive.current++;
    };
  }, [libraryId, fileId]);

  // Status messages (saved, not found, errors) clear themselves.
  useEffect(() => {
    if (!note) return undefined;
    const id = window.setTimeout(() => setNote(''), 2000);
    return () => window.clearTimeout(id);
  }, [note]);

  // The text glides bottom to top with the song: it creeps slowly while a line plays, then
  // eases the rest of the way when the next one starts. The intro reaches the middle on the
  // first word. Moved with a transform: scroll positions snap to whole pixels, which jerks.
  const timeRef = useRef(currentTime);
  timeRef.current = currentTime;
  const glideY = useRef(0);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (!box || !content || lines.length === 0) return undefined;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Scroll position that puts line `i` in the middle of the stage.
    const middle = (i: number): number => {
      const el = content.querySelector<HTMLElement>(`[data-line="${i}"]`);
      return el ? el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2 : 0;
    };

    const target = (): number => {
      const time = timeRef.current;
      const i = activeLine(lines, time);
      if (still) return i < 0 ? 0 : middle(i);
      if (i >= lines.length - 1) return middle(lines.length - 1);
      const fromTime = i < 0 ? 0 : lines[i].time;
      const fromY = i < 0 ? 0 : middle(i);
      const span = lines[i + 1].time - fromTime;
      const done = span > 0 ? Math.min(1, Math.max(0, (time - fromTime) / span)) : 1;
      return fromY + (middle(i + 1) - fromY) * done * (i < 0 ? 1 : GLIDE);
    };

    let frame = 0;
    let last = performance.now();
    let manual = false;
    glideY.current = target();

    const draw = (now: number) => {
      const dt = Math.max(0, now - last) / 1000;
      last = now;
      if (Date.now() < manualUntil.current) {
        manual = true;
      } else {
        // Carry on from wherever the user scrolled to.
        if (manual) glideY.current = box.scrollTop;
        manual = false;
        // Easing keeps seeks smooth, also while paused.
        glideY.current += (target() - glideY.current) * (1 - Math.exp(-dt / 0.35));
        box.scrollTop = 0;
        content.style.transform = `translate3d(0, ${-glideY.current}px, 0)`;
      }
      frame = requestAnimationFrame(draw);
    };
    draw(last);
    return () => cancelAnimationFrame(frame);
  }, [lines, status, deeper]);

  const search = async () => {
    const seq = alive.current;
    setStatus('searching');
    setNote('');
    const res = await window.gam
      .searchLyrics(libraryId, fileId, duration)
      .catch(() => ({ match: null, error: 'Search failed' }));
    if (alive.current !== seq) return;
    // Already have plain lyrics: only a timed result is an improvement.
    const match = res.match && (!text || res.match.synced) ? res.match : null;
    if (!match) {
      setStatus(text ? 'ready' : 'none');
      setNotFound(true);
      setNote(res.error ?? (text ? 'No timed lyrics found online' : 'No lyrics found online'));
      return;
    }
    setText(match.text);
    setStatus('ready');
    const saved = await window.gam
      .saveLyrics(libraryId, fileId, match.text)
      .catch((): LyricsSaveResult => ({ where: 'failed' }));
    if (alive.current === seq) setNote(SAVED_NOTE[saved.where]);
  };

  const lookUp = async () => {
    if (!name.trim() || looking) return;
    const seq = alive.current;
    setLooking(true);
    setNote('');
    const res = await window.gam
      .searchLyricsByName(name)
      .catch(() => ({ hits: [] as LyricsHit[], error: 'Search failed' }));
    if (alive.current !== seq) return;
    setLooking(false);
    // The song already has plain lyrics: only timed ones can replace them.
    setHits(text ? res.hits.filter((h) => h.synced) : res.hits);
    if (res.error) setNote(res.error);
  };

  const preview = (hit: LyricsHit) => {
    setBefore(text);
    setText(hit.text);
    setStatus('ready');
    setDeeper(false);
  };

  const backToResults = () => {
    setText(before ?? '');
    setStatus(before ? 'ready' : 'none');
    setBefore(null);
    setDeeper(true);
  };

  const keep = async () => {
    const seq = alive.current;
    setBefore(null);
    const saved = await window.gam
      .saveLyrics(libraryId, fileId, text)
      .catch((): LyricsSaveResult => ({ where: 'failed' }));
    if (alive.current === seq) setNote(SAVED_NOTE[saved.where]);
  };

  // Buttons must not also toggle play / pause on the stage underneath.
  const press = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  const center: React.CSSProperties = {
    margin: 'auto',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10
  };

  return (
    <div
      data-lyrics
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 2,
        borderRadius: edgeToEdge ? 0 : 12,
        paddingBottom: bottomSpace,
        boxSizing: 'border-box',
        overflow: 'hidden',
        background: 'rgba(10, 10, 16, 0.55)',
        backdropFilter: 'blur(18px)',
        color: '#fff',
        fontFamily: "'Segoe UI Variable Display', 'Segoe UI', Arial, sans-serif",
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column'
      }}
    >
      <div
        ref={boxRef}
        onWheel={() => {
          const box = boxRef.current;
          const content = contentRef.current;
          // Hand the glide position over to normal scrolling, without a jump.
          if (box && content && Date.now() >= manualUntil.current) {
            content.style.transform = '';
            box.scrollTop = glideY.current;
          }
          manualUntil.current = Date.now() + MANUAL_SCROLL_MS;
        }}
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          scrollbarWidth: 'none',
          display: 'flex',
          flexDirection: 'column',
          padding: '0 16px'
        }}
      >
        {deeper && (
          // Clicks and typing stay in this panel instead of controlling the player.
          <div
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            style={{ ...center, width: '100%', maxWidth: 460, padding: '40px 0 16px' }}
          >
            <div>Type the full song name and artist</div>
            <input
              autoFocus
              dir="auto"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void lookUp();
                if (e.key === 'Escape') setDeeper(false);
              }}
              style={{ ...button, width: '100%', boxSizing: 'border-box', cursor: 'text' }}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={button} onClick={() => void lookUp()}>
                {looking ? 'Searching...' : 'Search'}
              </button>
              <button type="button" style={button} onClick={() => setDeeper(false)}>
                Close
              </button>
            </div>
            {hits?.length === 0 && !looking && (
              <div style={{ fontSize: 15, opacity: 0.8 }}>
                Nothing found. Try the name in Persian or in English letters.
              </div>
            )}
            {hits?.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => preview(h)}
                style={{ ...button, width: '100%', borderRadius: 12, fontSize: 15 }}
              >
                <div dir="auto">{h.title}</div>
                <div dir="auto" style={{ fontSize: 13, opacity: 0.7 }}>
                  {h.artist} | {Math.floor(h.duration / 60)}:
                  {String(Math.floor(h.duration % 60)).padStart(2, '0')} |{' '}
                  {h.synced ? 'Timed' : 'Not timed'}
                </div>
              </button>
            ))}
          </div>
        )}
        {!deeper && status === 'loading' && <div style={center}>Loading lyrics...</div>}
        {!deeper && status === 'searching' && <div style={center}>Searching online...</div>}
        {!deeper && status === 'none' && (
          <div style={center}>
            <div>No lyrics for this song</div>
            <button
              type="button"
              style={button}
              onClick={press(() => (notFound ? setDeeper(true) : void search()))}
            >
              {notFound ? 'Look deeper' : 'Find lyrics online'}
            </button>
          </div>
        )}
        {!deeper && status === 'ready' && lines.length > 0 && (
          // Half a stage of space above and below lets the first and last lines sit in the middle.
          <div ref={contentRef} style={{ willChange: 'transform', fontFamily: lyricsFont.family }}>
            <div style={{ height: '75cqh' }} />
            {lines.map((l, i) => (
              <div
                key={i}
                data-line={i}
                dir="auto"
                onClick={press(() => {
                  manualUntil.current = 0;
                  onSeek(l.time);
                })}
                style={{
                  margin: '0 auto',
                  width: 'fit-content',
                  maxWidth: '100%',
                  padding: '6px 8px',
                  fontSize: 'clamp(19px, 7.8cqh, 38px)',
                  fontWeight: 700,
                  lineHeight: 1.3,
                  opacity: i === active ? 1 : 0.38,
                  transform: i === active ? 'scale(1.05)' : 'none',
                  // The new line lights up quickly; the old one takes 0.5s to fade back.
                  transition:
                    i === active
                      ? 'opacity 300ms ease, transform 300ms ease'
                      : 'opacity 500ms ease, transform 500ms ease'
                }}
              >
                {(shown === 'translated' && translation?.[i]) || l.text || '\u266a'}
                {shown === 'both' && translation?.[i] && (
                  <div dir="auto" style={{ fontSize: '0.65em', fontWeight: 400, opacity: 0.85 }}>{translation[i]}</div>
                )}
              </div>
            ))}
            <div style={{ height: '50cqh' }} />
          </div>
        )}
        {!deeper && status === 'ready' && lines.length === 0 && (
          <div style={{ margin: 'auto', padding: '16px 0' }}>
            <div dir="auto" style={{ whiteSpace: 'pre-wrap', fontSize: 20, lineHeight: 1.7, fontFamily: lyricsFont.family }}>
              {shown === 'original'
                ? text
                : sourceLines(text).map((line, i) => (
                    <div key={i} style={{ minHeight: '1.7em' }}>
                      {shown === 'both' ? line : translation?.[i] || line}
                      {shown === 'both' && translation?.[i] && (
                        <div style={{ fontSize: '0.75em', opacity: 0.7 }}>{translation[i]}</div>
                      )}
                    </div>
                  ))}
            </div>
            {before === null && (
              <button
                type="button"
                style={{ ...button, marginTop: 16 }}
                onClick={press(() => (notFound ? setDeeper(true) : void search()))}
              >
                {notFound ? 'Look deeper' : 'Find timed lyrics online'}
              </button>
            )}
          </div>
        )}
      </div>
      {status === 'ready' && (translation || foreign) && (
        <div style={{ position: 'absolute', top: 8, right: 8 }}>
          <button
            type="button"
            style={pill}
            disabled={translating}
            title={translation ? 'Switch original / translated' : 'Translate to English'}
            onClick={press(translation ? cycleMode : () => void translate())}
          >
            {translating ? 'Translating...' : translation ? MODE_LABEL[mode] : 'Translate'}
          </button>
        </div>
      )}
      {before !== null && (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', padding: 8 }}>
          <button type="button" style={button} onClick={press(() => void keep())}>
            Keep these lyrics
          </button>
          <button type="button" style={button} onClick={press(backToResults)}>
            Back to results
          </button>
        </div>
      )}
      {note && <div style={{ fontSize: 16, opacity: 0.7, padding: 6 }}>{note}</div>}
    </div>
  );
}

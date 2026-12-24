import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { IconArrowDownLeft } from '@tabler/icons-react';
import { COVER_WINDOW_TRANSITION } from '@shared/transition';

export const MIXIT_TOOLS = [
  { id: 'mix', label: 'Mix Doctor' },
  { id: 'split', label: 'Sound Splitter' },
  { id: 'clean', label: 'Sound Cleaner' },
  { id: 'fx', label: 'Game Effects' },
  { id: 'blend', label: 'Blend Audios' },
  { id: 'midi', label: 'Voice to MIDI' },
  { id: 'rec', label: 'Record Audio' }
] as const;

interface Request {
  tool: (typeof MIXIT_TOOLS)[number]['id'];
  libraryId: string;
  fileId: number;
  filename: string;
}

// Lives at app level, so it stays open when the song (and its player) changes.
let current: (Request & { seq: number }) | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const set = (r: typeof current) => {
  current = r;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function openMixit(r: Request): void {
  set({ ...r, seq: ++seq });
}

export function MixitWindowHost() {
  const request = useSyncExternalStore(subscribe, () => current);
  return request ? <MixitWindow key={request.seq} request={request} /> : null;
}

function MixitWindow({ request }: { request: Request }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [closing, setClosing] = useState(false);
  const { durationMs, cssEasing, blurPx } = COVER_WINDOW_TRANSITION;

  useEffect(() => {
    const small = { transform: 'scale(0.85)', opacity: 0, filter: `blur(${blurPx}px)` };
    const big = { transform: 'none', opacity: 1, filter: 'blur(0px)' };
    const a = box.current?.animate(closing ? [big, small] : [small, big], {
      duration: durationMs,
      easing: cssEasing,
      fill: closing ? 'forwards' : 'none'
    });
    if (closing && a) a.onfinish = () => set(null);
    return () => a?.cancel();
  }, [closing]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      setClosing(true);
    };
    // Esc pressed while the tool itself has focus.
    const onMessage = (e: MessageEvent) => {
      if (e.source === frame.current?.contentWindow && e.data?.type === 'gam-close') setClosing(true);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('message', onMessage);
    };
  }, []);

  const onLoad = async () => {
    let file: File | null = null;
    try {
      const res = await fetch(`wh3d-file://${request.libraryId}/${request.fileId}`);
      if (res.ok) {
        const blob = await res.blob();
        file = new File([blob], request.filename, { type: blob.type || 'audio/mpeg' });
      }
    } catch {
      // the tool still opens; the person can pick a file in it
    }
    frame.current?.contentWindow?.postMessage({ type: 'gam-open', tool: request.tool, file }, '*');
  };

  return (
    <div style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', zIndex: 890, pointerEvents: 'none' }}>
      <div
        ref={box}
        style={{ width: 'min(1100px, 92vw)', height: '88vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 20, background: '#020804', border: '1px solid var(--mantine-color-default-border)', boxShadow: '0 12px 36px rgba(0,0,0,0.45)', pointerEvents: 'auto', WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <div style={{ height: 48, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', padding: '0 8px' }}>
          <button
            type="button"
            aria-label="Close"
            title="Close (Esc)"
            onClick={() => setClosing(true)}
            style={{ width: 36, height: 36, padding: 0, display: 'grid', placeItems: 'center', borderRadius: '50%', border: '1px solid rgba(128,128,128,0.45)', background: 'rgba(128,128,128,0.25)', color: '#eef4e8', cursor: 'pointer' }}
          >
            <IconArrowDownLeft size={20} />
          </button>
        </div>
        <iframe
          ref={frame}
          title="Audio tools"
          src="gam-mixit://app/"
          allow="microphone"
          onLoad={() => void onLoad()}
          style={{ flex: 1, width: '100%', border: 0 }}
        />
      </div>
    </div>
  );
}

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { COVER_WINDOW_TRANSITION } from '@shared/transition';
import { IconArrowDownLeft } from '@tabler/icons-react';
import type { FileRecord } from '@shared/types';
import { ImagePreview } from './ImagePreview';
import { PlayerGlassStyles } from './PlayerGlass';

// Lives at app level, so it stays open when the song (and its player) changes.
interface Cover {
  libraryId: string;
  file: FileRecord;
  url: string;
  blob: Blob;
  from: DOMRect;
  /** New for every opening, so each one plays the zoom in. */
  id: number;
  closing?: boolean;
}
let current: Cover | null = null;
const listeners = new Set<() => void>();
const set = (c: Cover | null) => {
  if (current && current.url !== c?.url) URL.revokeObjectURL(current.url);
  current = c;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

let latest = 0;
let loading = false;

/** Closes the window with its animation, and cancels a cover still loading. */
export function closeCoverWindow(): void {
  latest++;
  loading = false;
  if (current && !current.closing) set({ ...current, closing: true });
}

/** The playing song or library changed: close the window. */
export function closeCoverForOtherSong(libraryId: string, fileId: number): void {
  if (current && (current.libraryId !== libraryId || current.file.id !== fileId)) closeCoverWindow();
}

export async function openCoverWindow(o: {
  libraryId: string;
  fileId: number;
  filename: string;
  url: string;
  from: DOMRect;
}): Promise<void> {
  // A second click on the cover closes the window.
  if (loading || (current && !current.closing)) return closeCoverWindow();
  const seq = ++latest;
  loading = true;
  let blob: Blob;
  try {
    const res = await fetch(o.url);
    if (!res.ok) return;
    blob = await res.blob();
  } finally {
    if (seq === latest) loading = false;
  }
  if (seq !== latest) return;
  const ext = blob.type.includes('png') ? 'png' : 'jpg';
  const file = {
    id: o.fileId,
    libraryId: o.libraryId,
    filename: `${o.filename.replace(/\.[^.]+$/, '')} cover.${ext}`,
    ext,
    sizeBytes: blob.size
  } as FileRecord;
  set({ libraryId: o.libraryId, file, blob, url: URL.createObjectURL(blob), from: o.from, id: seq });
}

export function CoverWindowHost() {
  const cover = useSyncExternalStore(subscribe, () => current);
  return cover ? <CoverWindow key={cover.id} cover={cover} /> : null;
}

function CoverWindow({ cover }: { cover: Cover }) {
  const ref = useRef<HTMLDivElement>(null);
  const closing = !!cover.closing;
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const grab = useRef<{ x: number; y: number } | null>(null);
  const move = (e: React.PointerEvent) => {
    if (!grab.current || !ref.current) return;
    // Keep at least part of the window (and the close button) reachable.
    const maxX = (window.innerWidth - ref.current.offsetWidth) / 2;
    const maxY = (window.innerHeight - ref.current.offsetHeight) / 2;
    setPos({
      x: Math.max(-maxX, Math.min(maxX, e.clientX - grab.current.x)),
      y: Math.max(-maxY, Math.min(maxY, e.clientY - grab.current.y))
    });
  };

  // A click anywhere else in the app closes the window (the click still does its job).
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element;
      // The cover thumbnail handles its own click (it toggles). Menus and
      // dialogs opened from the image are drawn outside the window.
      if (target.closest?.('[data-cover-toggle], .gam-ctx-panel, .gam-ctx-fly, .mantine-Popover-dropdown, .mantine-Modal-root')) return;
      // Compare positions, so it works even if something swallows the event.
      const r = ref.current?.getBoundingClientRect();
      if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
      closeCoverWindow();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, []);

  // Esc closes the window. An open right-click menu takes Esc first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.gam-ctx-panel')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeCoverWindow();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // Grows out of the thumbnail on open, shrinks back into it on close.
  const animate = (closingDown: boolean): Animation | null => {
    const el = ref.current;
    if (!el) return null;
    el.getAnimations().forEach((a) => a.cancel()); // measure the window at full size
    const r = el.getBoundingClientRect();
    const f = cover.from;
    const dx = f.left + f.width / 2 - (r.left + r.width / 2);
    const dy = f.top + f.height / 2 - (r.top + r.height / 2);
    const { durationMs, cssEasing, blurPx } = COVER_WINDOW_TRANSITION;
    const small = {
      transform: `translate(${dx}px, ${dy}px) scale(${f.width / r.width})`,
      opacity: 0,
      filter: `blur(${blurPx}px)`
    };
    const big = { transform: 'none', opacity: 1, filter: 'blur(0px)' };
    return el.animate(closingDown ? [big, small] : [small, big], {
      duration: durationMs,
      easing: cssEasing,
      fill: 'both'
    });
  };
  useLayoutEffect(() => {
    const a = animate(false);
    // Drop the finished animation so the window renders normally.
    a?.finished.then(() => a.cancel()).catch(() => {});
    // Without this, a second run (React dev mode) measures the shrunken window and only fades.
    return () => a?.cancel();
  }, []);
  useEffect(() => {
    if (!closing) return;
    const zoom = animate(true);
    if (!zoom) return set(null);
    // Clicks pass through while it is leaving.
    if (ref.current) ref.current.style.pointerEvents = 'none';
    zoom.onfinish = () => set(null);
  }, [closing]);

  return (
    <div style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', zIndex: 900, pointerEvents: 'none' }}>
      <PlayerGlassStyles />
      <div
        style={{ transform: `translate(${pos.x}px, ${pos.y}px)`, pointerEvents: closing ? 'none' : 'auto' }}
      >
        <div
          ref={ref}
          style={{ width: 'min(78vw, 78vh - 56px)', height: 'calc(min(78vw, 78vh - 56px) + 56px)', display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 20, color: 'var(--mantine-color-text)', border: '1px solid var(--mantine-color-default-border)', boxShadow: '0 12px 36px rgba(0,0,0,0.35)' }}
        >
          <div
            title="Drag to move"
            onPointerDown={(e) => {
              grab.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={move}
            onPointerUp={() => (grab.current = null)}
            onPointerCancel={() => (grab.current = null)}
            style={{ position: 'relative', height: 56, flexShrink: 0, background: 'linear-gradient(135deg, rgba(59,91,219,0.1), rgba(255,0,0,0.1)), color-mix(in srgb, var(--mantine-color-body) 55%, transparent)', backdropFilter: 'blur(14px) saturate(130%)', cursor: 'move', touchAction: 'none', display: 'grid', placeItems: 'center' }}
          >
            <span style={{ width: 56, height: 6, borderRadius: 3, background: 'currentColor', opacity: 0.55 }} />
          <button
            type="button"
            aria-label="Close"
            title="Close"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={closeCoverWindow}
            style={{ position: 'absolute', top: 8, right: 10, width: 40, height: 40, padding: 0, display: 'grid', placeItems: 'center', borderRadius: '50%', border: '1px solid rgba(128,128,128,0.45)', background: 'rgba(128,128,128,0.25)', color: 'inherit', cursor: 'pointer' }}
          >
            <IconArrowDownLeft size={22} />
          </button>
          </div>
          <div style={{ position: 'relative', flex: 1, minHeight: 0, isolation: 'isolate', background: 'var(--mantine-color-body)' }}>
            <ImagePreview
              key={cover.url}
              libraryId={cover.libraryId}
              file={cover.file}
              srcOverride={cover.url}
              bitmapOverride={() => createImageBitmap(cover.blob)}
              originalBlob={cover.blob}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ipc } from '../ipc-client';

/** Our own window buttons (Windows / Linux). In the mini player, close becomes
 *  "back to the full window", the same as pressing I. */
export const MINI_STATE_EVENT = 'gam-mini-state';
export const EXIT_MINI_EVENT = 'gam-exit-mini';

// Windows 11 caption button look: its icon font, sizes and hover / pressed colors.
const CSS = `
  .gam-wc { position: fixed; top: 0; right: 0; height: 43px; display: flex; z-index: 100000; -webkit-app-region: no-drag;
    transition: opacity 260ms ease; }
  .gam-wc[data-idle] { opacity: 0; pointer-events: none; }
  /* Fullscreen: the buttons are hidden, so their empty box must not catch clicks meant
     for the top bar controls that slide into that corner. */
  html[data-gam-fs='true'] .gam-wc { pointer-events: none; }
  /* A viewer is filling the window (preview or modal fullscreen). */
  html[data-gam-viewer-full] .gam-wc { opacity: 0; pointer-events: none; }
  html[data-gam-viewer-full] .gam-wc button { pointer-events: none; }
  .gam-wc button { all: unset; width: 46px; height: 43px; display: flex; align-items: center; justify-content: center;
    font: 10px/1 'Segoe Fluent Icons', 'Segoe MDL2 Assets'; color: var(--mantine-color-text); -webkit-app-region: no-drag; }
  .gam-wc button:hover { background: rgba(128,128,128,0.16); }
  .gam-wc button:active { background: rgba(128,128,128,0.1); }
  .gam-wc button[data-close]:hover { background: #c42b1c; color: #fff; }
  .gam-wc button[data-close]:active { background: #c83c31; color: #fff; }
  .gam-wc[data-inactive] button:not(:hover) { color: rgba(128,128,128,0.8); }
`;

/** Mini player: the buttons fade out after this long without mouse movement. */
const IDLE_MS = 1000;

// Glyph codes in the Windows icon font.
const GLYPH = { minimize: '\uE921', maximize: '\uE922', restore: '\uE923', close: '\uE8BB' };

export function WindowControls() {
  const [mini, setMini] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [active, setActive] = useState(true);

  const [idle, setIdle] = useState(false);
  const overButtons = useRef(false);
  const idleTimer = useRef<number>();
  const wake = () => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => {
      if (!overButtons.current) setIdle(true);
    }, IDLE_MS);
  };

  // Only in the mini player. Any mouse movement over the window brings them back.
  useEffect(() => {
    if (!mini) return;
    overButtons.current = false;
    wake();
    window.addEventListener('pointermove', wake, true);
    window.addEventListener('pointerdown', wake, true);
    return () => {
      window.removeEventListener('pointermove', wake, true);
      window.removeEventListener('pointerdown', wake, true);
      window.clearTimeout(idleTimer.current);
      setIdle(false);
    };
  }, [mini]);

  // Windows greys the buttons while another app is focused.
  useEffect(() => {
    const onFocus = () => setActive(true);
    const onBlur = () => setActive(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const onMini = (e: Event) => setMini(!!(e as CustomEvent<boolean>).detail);
    const onResize = () =>
      setMaximized(window.outerWidth >= screen.availWidth && window.outerHeight >= screen.availHeight);
    onResize();
    window.addEventListener(MINI_STATE_EVENT, onMini);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener(MINI_STATE_EVENT, onMini);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  if (navigator.userAgent.includes('Mac')) return null;
  const i = (n: number) => ({ '--i': n }) as CSSProperties;

  return createPortal(
    <div
      className="gam-wc"
      data-inactive={active ? undefined : true}
      data-idle={mini && idle ? true : undefined}
      onPointerEnter={() => (overButtons.current = true)}
      onPointerLeave={() => {
        overButtons.current = false;
        if (mini) wake();
      }}
    >
      <style>{CSS}</style>
      <button type="button" className="gam-caption-btn" style={i(0)} title="Minimize" onClick={() => void ipc.windowControl('minimize')}>
        {GLYPH.minimize}
      </button>
      {!mini && (
        <button type="button" className="gam-caption-btn" style={i(1)} title={maximized ? 'Restore' : 'Maximize'} onClick={() => void ipc.windowControl('maximize')}>
          {maximized ? GLYPH.restore : GLYPH.maximize}
        </button>
      )}
      {mini ? (
        <button type="button" className="gam-caption-btn" style={i(2)} title="Back to full window (I)" onClick={() => window.dispatchEvent(new Event(EXIT_MINI_EVENT))}>
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
            <path d="M9.5 9.5L0.5 0.5M0.5 7V0.5H7" />
          </svg>
        </button>
      ) : (
        <button type="button" data-close className="gam-caption-btn" style={i(2)} title="Close" onClick={() => void ipc.windowControl('close')}>
          {GLYPH.close}
        </button>
      )}
    </div>,
    document.body
  );
}

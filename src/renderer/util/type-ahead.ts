// Explorer-style "press a letter to jump" for the content browser.
// The player keeps the keyboard until you click inside the browser
// (an element marked data-file-browser); clicking anywhere else gives it back.
//
// The listeners are added at import time, so they run before the player's
// window listeners and can take a letter / number away from them.
import { useEffect, useRef } from 'react';

let browserHasKeys = false;
let handler: ((char: string) => void) | null = null;

window.addEventListener(
  'mousedown',
  (e) => {
    browserHasKeys = !!(e.target as Element | null)?.closest?.('[data-file-browser]');
  },
  true
);

window.addEventListener(
  'keydown',
  (e) => {
    if (!browserHasKeys || !handler) return;
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    if (!/^[\p{L}\p{N}]$/u.test(e.key)) return;
    const t = e.target as HTMLElement | null;
    if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable)) return;
    if (document.querySelector('[role="dialog"]')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    handler(e.key.toLocaleLowerCase());
  },
  true
);

/** `names` in on-screen order. The same key again moves to the next match. */
export function useTypeAhead(
  names: () => string[],
  current: () => number,
  pick: (index: number) => void
): void {
  const ref = useRef({ names, current, pick });
  ref.current = { names, current, pick };
  useEffect(() => {
    const h = (char: string) => {
      const list = ref.current.names();
      const from = ref.current.current();
      for (let n = 1; n <= list.length; n++) {
        const i = (from + n) % list.length;
        if (list[i].toLocaleLowerCase().startsWith(char)) return ref.current.pick(i);
      }
    };
    handler = h;
    return () => {
      if (handler === h) handler = null;
    };
  }, []);
}

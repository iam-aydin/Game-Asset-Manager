import { useEffect, useState, useSyncExternalStore } from 'react';

/** Open/closed state kept outside App, so opening a panel redraws only that panel. */
export function createPanelFlag() {
  let open = false;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const get = () => open;
  return {
    subscribe,
    get,
    set(next: boolean) {
      open = next;
      listeners.forEach((l) => l());
    },
    use: () => useSyncExternalStore(subscribe, get)
  };
}

export type PanelFlag = ReturnType<typeof createPanelFlag>;

export const preferencesPanel = createPanelFlag();
export const librariesPanel = createPanelFlag();

/** The same value, delivered after the animation so a slow redraw cannot delay it. */
export function useSettledPanel(flag: PanelFlag, delayMs = 420): boolean {
  const [value, setValue] = useState(flag.get);
  useEffect(() => {
    let timer: number | undefined;
    const unsubscribe = flag.subscribe(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setValue(flag.get()), delayMs);
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [flag, delayMs]);
  return value;
}

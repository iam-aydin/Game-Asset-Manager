import { useSyncExternalStore } from 'react';

/** Font for song lyrics only; the rest of the app is not affected. */
const FALLBACK = "'Vazirmatn Variable', 'Segoe UI', Arial, sans-serif";

export const LYRICS_FONTS = [
  { value: 'montserrat', label: 'Montserrat', family: `'Montserrat Variable', ${FALLBACK}` },
  { value: 'oswald', label: 'Oswald', family: `'Oswald Variable', ${FALLBACK}` },
  { value: 'bebas', label: 'Bebas Neue', family: `'Bebas Neue', ${FALLBACK}` },
  { value: 'arial', label: 'Arial', family: `Arial, ${FALLBACK}` },
  { value: 'segoe', label: 'Segoe UI', family: `'Segoe UI Variable Display', ${FALLBACK}` }
];

const KEY = 'gam:lyricsFont';
const listeners = new Set<() => void>();

function read() {
  const saved = localStorage.getItem(KEY);
  return LYRICS_FONTS.find((f) => f.value === saved) ?? LYRICS_FONTS[0]!;
}

export function setLyricsFont(value: string): void {
  localStorage.setItem(KEY, value);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // 'storage' covers changes made in another window.
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function useLyricsFont() {
  return useSyncExternalStore(subscribe, read);
}

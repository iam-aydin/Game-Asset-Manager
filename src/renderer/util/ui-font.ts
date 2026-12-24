import '@fontsource-variable/montserrat';
import '@fontsource-variable/oswald';
import '@fontsource/bebas-neue';

/** App-wide interface font, picked in Preferences > Theme. */
export const UI_FONTS = [
  { value: 'montserrat', label: 'Montserrat', stack: "'Montserrat Variable', 'Segoe UI', system-ui, sans-serif" },
  { value: 'oswald', label: 'Oswald', stack: "'Oswald Variable', 'Segoe UI', system-ui, sans-serif" },
  { value: 'bebas', label: 'Bebas Neue', stack: "'Bebas Neue', 'Segoe UI', system-ui, sans-serif" },
  { value: 'arial', label: 'Arial', stack: 'Arial, Helvetica, sans-serif' },
  { value: 'segoe', label: 'Segoe UI', stack: "'Segoe UI', system-ui, sans-serif" }
];

const KEY = 'gam:uiFont';
const DEFAULT_FONT = 'montserrat';

export function readUiFont(): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && UI_FONTS.some((f) => f.value === saved)) return saved;
  } catch {
    // ignore
  }
  return DEFAULT_FONT;
}

function paint(id: string): void {
  const font = UI_FONTS.find((f) => f.value === id) ?? UI_FONTS[0];
  const style = document.documentElement.style;
  style.setProperty('--mantine-font-family', font.stack);
  style.setProperty('--mantine-font-family-headings', font.stack);
}

export function setUiFont(id: string): void {
  paint(id);
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // ignore
  }
}

/** Call once per window at startup; also follows changes made in other windows. */
export function initUiFont(): void {
  paint(readUiFont());
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) paint(readUiFont());
  });
}

// Keeps the page in the theme the settings and the system call for. One effect: it reads the settings and the system's
// light or dark, and when the answer changes it writes the theme's variables. Nothing else in the app is touched.
import { untrack } from 'svelte';
import { settings } from '../state/settings.svelte';
import { applyTheme } from './apply';
import { builtinTheme, DEFAULT_DARK } from './builtin';
import { effectiveThemeId } from './select';

const REMEMBER = 'mf-theme';

/** The theme on screen. `rev` counts switches, for what has to be drawn again (diagrams). */
export const themeState = $state({ id: DEFAULT_DARK, rev: 0 });

let applied: string | null = null;

/** Put a theme on the page; the first frame after it is timed as `mf-theme-switch`. */
function show(id: string): void {
  if (id === applied) return;
  const def = builtinTheme(id) ?? builtinTheme(DEFAULT_DARK)!;
  const start = performance.now();
  applyTheme(def);
  applied = id;
  document.documentElement.dataset.theme = id;
  themeState.id = id;
  themeState.rev++;
  try {
    localStorage.setItem(REMEMBER, id);
  } catch {
    // Storage may be off; the next start then paints Dusk first.
  }
  requestAnimationFrame(() => {
    performance.measure('mf-theme-switch', { start, end: performance.now() });
  });
}

/** Before the first frame: the theme that was showing last time, so a light theme does not start dark. */
export function bootTheme(): void {
  try {
    const id = localStorage.getItem(REMEMBER);
    if (id && builtinTheme(id) && id !== DEFAULT_DARK) show(id);
  } catch {
    // Nothing remembered.
  }
}

const systemQuery = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null);

/** Follow the settings and the system from now on; returns a function that stops. */
export function startThemeSync(): () => void {
  const query = systemQuery();
  let systemDark = $state(query?.matches ?? true);
  const onChange = () => (systemDark = query?.matches ?? true);
  query?.addEventListener('change', onChange);
  const stop = $effect.root(() => {
    $effect(() => {
      const id = effectiveThemeId(settings.theme, systemDark);
      untrack(() => show(id));
    });
  });
  return () => {
    stop();
    query?.removeEventListener('change', onChange);
    applied = null;
  };
}

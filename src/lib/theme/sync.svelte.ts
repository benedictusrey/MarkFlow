// Keeps the page in the theme the settings and the system call for. One effect: it reads the settings and the system's
// light or dark, and when the answer changes it writes the theme's variables. Nothing else in the app is touched.
import { untrack } from 'svelte';
import { settings, settingsLoad } from '../state/settings.svelte';
import { applyTheme } from './apply';
import { builtinTheme, DEFAULT_DARK } from './builtin';
import { effectiveThemeId } from './select';

const REMEMBER = 'mf-theme';

/** The theme on screen. `rev` counts switches, for what has to be drawn again (diagrams). */
/** `systemDark` is the system's own light or dark, for the gallery to know what a pick would do. */
export const themeState = $state({ id: DEFAULT_DARK, rev: 0, systemDark: true });

let applied: string | null = null;

/** Run `done` after the browser has painted the frame that follows now: a frame callback, then the task after it. */
function afterPaint(done: () => void): void {
  requestAnimationFrame(() => {
    if (typeof MessageChannel !== 'function') return void setTimeout(done, 0);
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      done();
    };
    ch.port2.postMessage(0);
  });
}

/**
 * Put a theme on the page at once. The switch is timed as `mf-theme-switch`, from `from` (the pick that asked for it)
 * until the frame after it has been painted.
 */
export function showTheme(id: string, from: number = performance.now()): void {
  if (id === applied) return;
  const def = builtinTheme(id) ?? builtinTheme(DEFAULT_DARK)!;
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
  afterPaint(() => performance.measure('mf-theme-switch', { start: from, end: performance.now() }));
}

/** Before the first frame: the theme that was showing last time, so a light theme does not start dark. */
export function bootTheme(): void {
  try {
    const id = localStorage.getItem(REMEMBER);
    if (id && builtinTheme(id) && id !== DEFAULT_DARK) showTheme(id);
  } catch {
    // Nothing remembered.
  }
}

const systemQuery = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null);

/** Follow the settings and the system from now on; returns a function that stops. */
export function startThemeSync(): () => void {
  const query = systemQuery();
  let systemDark = $state(query?.matches ?? true);
  themeState.systemDark = systemDark;
  const onChange = () => {
    systemDark = query?.matches ?? true;
    themeState.systemDark = systemDark;
  };
  query?.addEventListener('change', onChange);
  const stop = $effect.root(() => {
    $effect(() => {
      // Until the saved settings are read they are only defaults: the theme from the last run stays.
      if (!settingsLoad.done) return;
      const id = effectiveThemeId(settings.theme, systemDark);
      untrack(() => showTheme(id));
    });
  });
  return () => {
    stop();
    query?.removeEventListener('change', onChange);
    applied = null;
  };
}

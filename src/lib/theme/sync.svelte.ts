// Keeps the page in the theme the settings and the system call for. One effect: it reads the settings and the system's
// light or dark, and when the answer changes it writes the theme's variables. Nothing else in the app is touched.
import { untrack } from 'svelte';
import { settings, settingsLoad } from '../state/settings.svelte';
import { setWindowBackdropDark } from '../ipc/api';
import { applyTheme, themeCss } from './apply';
import { luminance, parseColor } from './contrast';
import { builtinTheme, DEFAULT_DARK } from './builtin';
import { isThemeDef, type ThemeDef } from './schema';
import { effectiveThemeId, themeDefById } from './select';
import { ensureUserThemes, userThemes } from './userThemes.svelte';

const REMEMBER = 'mf-theme';
/** A user theme is remembered whole (the list of user themes is not read yet when the first frame is painted). */
const REMEMBER_DEF = 'mf-theme-def';

/** The theme on screen. `rev` counts switches, for what has to be drawn again (diagrams). */
/** `systemDark` is the system's own light or dark, for the gallery to know what a pick would do. */
export const themeState = $state({ id: DEFAULT_DARK, rev: 0, systemDark: true });

let applied: string | null = null;
/** The user themes that have been on screen, by id: what a theme was, once its file is gone. */
const lastDefs = new Map<string, ThemeDef>();
/** What is written for `applied`: a user theme saved again under the same name has the same id and new colours. */
let appliedCss = '';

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
  const def = themeDefById(id) ?? builtinTheme(DEFAULT_DARK)!;
  if (id === applied && themeCss(def) === appliedCss) return;
  put(id, def, from);
}

/**
 * Whether the window's backdrop (Mica, the title bar and frame) should be dark: the theme's own kind, so a light theme on
 * a dark system gets a light Mica. A high contrast theme goes by its chrome colour.
 */
export function backdropIsDark(def: ThemeDef): boolean {
  if (def.kind !== 'hc') return def.kind === 'dark';
  const chrome = parseColor(def.colors['--bg-chrome']);
  return chrome ? luminance(chrome) < 0.5 : true;
}

function put(id: string, def: ThemeDef, from: number): void {
  applyTheme(def);
  // Only the native window's backdrop: the page's prefers-color-scheme stays the system's (R119).
  void setWindowBackdropDark(backdropIsDark(def));
  if (id.startsWith('user:')) lastDefs.set(id, def);
  applied = id;
  appliedCss = themeCss(def);
  document.documentElement.dataset.theme = id;
  themeState.id = id;
  themeState.rev++;
  try {
    localStorage.setItem(REMEMBER, id);
    if (id.startsWith('user:')) localStorage.setItem(REMEMBER_DEF, JSON.stringify(def));
    else localStorage.removeItem(REMEMBER_DEF);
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
    else if (id?.startsWith('user:')) {
      const def: unknown = JSON.parse(localStorage.getItem(REMEMBER_DEF) ?? 'null');
      if (isThemeDef(def)) put(id, def, performance.now());
    }
  } catch {
    // Nothing remembered.
  }
}

/** What a user theme was when it was last shown, here or in the run before (the remembered whole theme). */
function lastDefOf(id: string): ThemeDef | undefined {
  const known = lastDefs.get(id);
  if (known) return known;
  try {
    if (localStorage.getItem(REMEMBER) !== id) return undefined;
    const def: unknown = JSON.parse(localStorage.getItem(REMEMBER_DEF) ?? 'null');
    return isThemeDef(def) ? def : undefined;
  } catch {
    return undefined;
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
      // A user theme may be what the settings name: until the list of them is read it is not known to be gone.
      const t = settings.theme;
      if (!userThemes.loaded && [t.id, t.dark, t.light].some((x) => x.startsWith('user:'))) {
        void ensureUserThemes();
        return;
      }
      const id = effectiveThemeId(t, systemDark, t.id.startsWith('user:') ? lastDefOf(t.id) : undefined);
      untrack(() => showTheme(id));
    });
  });
  return () => {
    stop();
    query?.removeEventListener('change', onChange);
    applied = null;
    appliedCss = '';
    lastDefs.clear();
  };
}

// Which theme is showing, and what picking one writes to the settings. Pure: no DOM, no store.
import { colorSchemeOf } from './apply';
import { DEFAULT_DARK, DEFAULT_LIGHT, builtinTheme } from './builtin';
import type { ThemeDef } from './schema';
import { userThemeDef } from './userThemes.svelte';

export interface ThemeSetting {
  id: string;
  followSystem: boolean;
  /** The theme used while the system is dark and following it. */
  dark: string;
  /** The theme used while the system is light and following it. */
  light: string;
}

/** The definition of a built-in or user theme; undefined for an id that is neither (a deleted user theme, say). */
export const themeDefById = (id: string): ThemeDef | undefined => builtinTheme(id) ?? userThemeDef(id);

export const isKnownTheme = (id: string): boolean => themeDefById(id) !== undefined;

/** The built-in a theme of this kind falls back to: Dusk for dark, Dawn for light, the high contrast theme of the same scheme for high contrast. */
export function defaultThemeFor(def: ThemeDef): string {
  if (def.kind === 'hc') return colorSchemeOf(def) === 'light' ? 'hc-light' : 'hc-dark';
  return def.kind === 'light' ? DEFAULT_LIGHT : DEFAULT_DARK;
}

/**
 * The theme to show: the chosen one, or the dark or light of the pair when following the system. A user theme that is
 * gone falls back to the default of its own kind when `gone` (what was last on screen under that id) says what that was;
 * otherwise the system's light or dark decides.
 */
export function effectiveThemeId(theme: ThemeSetting, systemDark: boolean, gone?: ThemeDef): string {
  if (!theme.followSystem) {
    if (isKnownTheme(theme.id)) return theme.id;
    if (gone && theme.id.startsWith('user:')) return defaultThemeFor(gone);
    return theme.id.startsWith('user:') && !systemDark ? DEFAULT_LIGHT : DEFAULT_DARK;
  }
  const slot = systemDark ? theme.dark : theme.light;
  if (isKnownTheme(slot)) return slot;
  return systemDark ? DEFAULT_DARK : DEFAULT_LIGHT;
}

export interface Pick {
  patch: { theme: Partial<ThemeSetting> };
  /** The pick turned following the system off (it was on): say so. */
  stoppedFollowing: boolean;
}

/**
 * The settings patch for picking `id` in the gallery; a pick always shows at once. It sets `id`. While following the
 * system: a theme of the system's own kind (dark on a dark system) also sets the slot of that kind; any other theme
 * (and every high contrast theme, which is a need, not a mood) turns following off, because the system would
 * otherwise keep showing the other one. Null for an unknown theme.
 */
export function pickThemePatch(id: string, current: ThemeSetting, systemDark: boolean): Pick | null {
  const def = themeDefById(id);
  if (!def) return null;
  const kind = def.kind;
  if (!current.followSystem) return { patch: { theme: { id } }, stoppedFollowing: false };
  if (kind === 'hc' || (kind === 'dark') !== systemDark) return { patch: { theme: { id, followSystem: false } }, stoppedFollowing: true };
  return { patch: { theme: { id, [kind === 'dark' ? 'dark' : 'light']: id } }, stoppedFollowing: false };
}

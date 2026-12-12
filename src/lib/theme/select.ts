// Which theme is showing, and what picking one writes to the settings. Pure: no DOM, no store.
import { BUILTIN_THEMES, DEFAULT_DARK, DEFAULT_LIGHT } from './builtin';

export interface ThemeSetting {
  id: string;
  followSystem: boolean;
  /** The theme used while the system is dark and following it. */
  dark: string;
  /** The theme used while the system is light and following it. */
  light: string;
}

export const isKnownTheme = (id: string): boolean => BUILTIN_THEMES.some((t) => t.id === id);

/** The theme to show: the chosen one, or the dark or light of the pair when following the system. */
export function effectiveThemeId(theme: ThemeSetting, systemDark: boolean): string {
  if (!theme.followSystem) return isKnownTheme(theme.id) ? theme.id : DEFAULT_DARK;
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
  const found = BUILTIN_THEMES.find((t) => t.id === id);
  if (!found) return null;
  const kind = found.def.kind;
  if (!current.followSystem) return { patch: { theme: { id } }, stoppedFollowing: false };
  if (kind === 'hc' || (kind === 'dark') !== systemDark) return { patch: { theme: { id, followSystem: false } }, stoppedFollowing: true };
  return { patch: { theme: { id, [kind === 'dark' ? 'dark' : 'light']: id } }, stoppedFollowing: false };
}

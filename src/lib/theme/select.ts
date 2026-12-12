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

/**
 * The settings patch for picking `id` in the gallery. It sets `id`; while following the system it also sets the slot of the
 * theme's kind; a high contrast theme turns following off, because it is a need, not a mood. Null for an unknown theme.
 */
export function pickThemePatch(id: string, current: ThemeSetting): { theme: Partial<ThemeSetting> } | null {
  const found = BUILTIN_THEMES.find((t) => t.id === id);
  if (!found) return null;
  const kind = found.def.kind;
  if (kind === 'hc') return { theme: { id, followSystem: false } };
  return { theme: current.followSystem ? { id, [kind === 'dark' ? 'dark' : 'light']: id } : { id } };
}

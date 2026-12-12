// The theme file people share: `{ format: 'markflow-theme', version: 1, theme }` in a `.markflow-theme.json`.
// Reading it is the only way a theme from outside gets in, so every value is checked on the way.
import { t } from '../i18n/t';
import { MD_TOKENS, PROSE_TOKENS, themeProblems, UI_TOKENS, type ThemeDef } from './schema';

export const THEME_FORMAT = 'markflow-theme';
export const THEME_VERSION = 1;
/** The largest theme file read or written. A theme is a few kilobytes; this only stops a wrong file. */
export const MAX_THEME_BYTES = 1024 * 1024;
export const THEME_EXTENSION = '.markflow-theme.json';

const inOrder = <K extends string>(tokens: readonly K[], from: Record<string, string>): Record<K, string> => Object.fromEntries(tokens.map((k) => [k, from[k]!])) as Record<K, string>;

/** A valid theme with its keys in the schema's order and nothing else on it, so equal themes are equal text. */
export const normalizeTheme = (d: ThemeDef): ThemeDef => ({ name: d.name, kind: d.kind, colors: inOrder(UI_TOKENS, d.colors), syntax: inOrder(MD_TOKENS, d.syntax), preview: inOrder(PROSE_TOKENS, d.preview) });

/** The text of the file for a theme. */
export const themeFile = (def: ThemeDef): string => `${JSON.stringify({ format: THEME_FORMAT, version: THEME_VERSION, theme: def }, null, 2)}\n`;

/** An id part for a theme name: lower case letters, digits and single dashes, at most 48 characters; `theme` when nothing is left. */
export function slugOf(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return slug || 'theme';
}

export const userThemeId = (name: string): string => `user:${slugOf(name)}`;

const tooLarge = (text: string) => text.length > MAX_THEME_BYTES || new TextEncoder().encode(text).length > MAX_THEME_BYTES;

/** The theme in a MarkFlow theme file. Throws, with a sentence for the user, for anything else. */
export function parseThemeFile(text: string): ThemeDef {
  if (tooLarge(text)) throw new Error(t('studio.fileTooLarge'));
  let root: unknown;
  try {
    root = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(t('studio.notThemeFile'));
  }
  if (!root || typeof root !== 'object') throw new Error(t('studio.notThemeFile'));
  const f = root as Record<string, unknown>;
  if (f.format !== THEME_FORMAT) throw new Error(t('studio.notThemeFile'));
  if (f.version !== THEME_VERSION) throw new Error(t('studio.themeVersion'));
  const problems = themeProblems(f.theme);
  if (problems.length) throw new Error(t('studio.themeInvalid', { problems: problems.slice(0, 3).join('; ') }));
  // Only what a theme is: nothing else the file carried goes on.
  return normalizeTheme(f.theme as ThemeDef);
}

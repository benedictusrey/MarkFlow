// Bringing a theme in from a file. Apart from the rest of the theme code so the main bundle does not carry the
// VS Code reader and the factory it builds with: only the Theme Studio, a lazy chunk, uses this.
import { MAX_THEME_BYTES, parseThemeFile, slugOf, themeFile, THEME_FORMAT } from './file';
import { t } from '../i18n/t';
import { fixTheme } from './factory';
import { importVsCodeTheme, stripJsonc } from './vscodeImport';
import { ensureUserThemes, saveUserTheme, userThemes } from './userThemes.svelte';
import { MAX_NAME, type ThemeDef } from './schema';

const MAX_SUFFIX_TRIES = 1000;

const tooLarge = (text: string) => text.length > MAX_THEME_BYTES || new TextEncoder().encode(text).length > MAX_THEME_BYTES;

/**
 * A theme from the text of a picked file: a MarkFlow theme file (comments and trailing commas allowed), or else a VS Code
 * colour theme. A MarkFlow file that misses a contrast pair is adjusted like a generated theme, so what is used passes.
 */
export function readThemeImport(text: string): ThemeDef {
  if (tooLarge(text)) throw new Error(t('studio.fileTooLarge'));
  let root: unknown;
  const plain = stripJsonc(text);
  try {
    root = JSON.parse(plain);
  } catch {
    root = null;
  }
  if (root && typeof root === 'object' && (root as Record<string, unknown>).format === THEME_FORMAT) return usable(fixTheme(parseThemeFile(plain)));
  return importVsCodeTheme(text);
}

/** The fixed theme, or an error when some pair could not be made to pass: a broken theme is never shipped. */
function usable(out: { theme: ThemeDef; failed: string[] }): ThemeDef {
  if (out.failed.length) throw new Error(t('studio.unreadable'));
  return out.theme;
}

/**
 * Import the text of a theme file (ours or VS Code's) as a user theme. A theme equal to one already there is that
 * one; a different theme with a taken name gets a number after it, so an import never replaces anything.
 */
export async function importThemeText(text: string): Promise<string> {
  await ensureUserThemes();
  const def: ThemeDef = readThemeImport(text);
  const same = userThemes.list.find((x) => x.id === `user:${slugOf(def.name)}`);
  if (same && themeFile(same.def) === themeFile(def)) return same.id;
  let name = def.name;
  // The number goes after a base cut short enough that the whole id still fits the 48 characters the id keeps.
  for (let n = 2; n < MAX_SUFFIX_TRIES && userThemes.list.some((x) => x.id === `user:${slugOf(name)}`); n++) {
    const tail = ` ${n}`;
    name = `${[...def.name].slice(0, Math.min(MAX_NAME - tail.length, 48 - tail.length)).join('')}${tail}`;
  }
  // If the tries ran out the backend says `exists` rather than overwrite.
  return saveUserTheme({ ...def, name });
}

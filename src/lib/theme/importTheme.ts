// Bringing a theme in from a file. Apart from the rest of the theme code so the main bundle does not carry the
// VS Code reader and the factory it builds with: only the Theme Studio, a lazy chunk, uses this.
import { MAX_THEME_BYTES, parseThemeFile, slugOf, themeFile, THEME_FORMAT } from './file';
import { t } from '../i18n/t';
import { fixTheme } from './factory';
import { importVsCodeTheme, stripJsonc } from './vscodeImport';
import { saveUserTheme, userThemes } from './userThemes.svelte';
import type { ThemeDef } from './schema';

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
  if (root && typeof root === 'object' && (root as Record<string, unknown>).format === THEME_FORMAT) return fixTheme(parseThemeFile(plain)).theme;
  return importVsCodeTheme(text);
}

/**
 * Import the text of a theme file (ours or VS Code's) as a user theme. A theme equal to one already there is that
 * one; a different theme with a taken name gets a number after it, so an import never replaces anything.
 */
export async function importThemeText(text: string): Promise<string> {
  const def: ThemeDef = readThemeImport(text);
  const same = userThemes.list.find((x) => x.id === `user:${slugOf(def.name)}`);
  if (same && themeFile(same.def) === themeFile(def)) return same.id;
  let name = def.name;
  for (let n = 2; userThemes.list.some((x) => x.id === `user:${slugOf(name)}`); n++) name = `${def.name.slice(0, 55)} ${n}`;
  return saveUserTheme({ ...def, name });
}

// Words for what goes wrong with a theme. The checks and the backend speak in codes and token names; the user is
// told in the string table's words, never in the checks' own English.
import { t } from '../i18n/t';

/** The first few places a theme is wrong, as names (`--accent`, `name`), for the sentence that says it cannot be used. */
export function invalidMessage(problems: readonly string[]): string {
  const where = [...new Set(problems.map((p) => /(--[a-z0-9-]+)/.exec(p)?.[1] ?? /^(name|kind|colors|syntax|preview)\b/.exec(p)?.[1] ?? 'theme'))].slice(0, 3).join(', ');
  return t('studio.themeInvalid', { where });
}

const CODES: Record<string, string> = {
  invalid: 'studio.err.invalid',
  'too-large': 'studio.fileTooLarge',
  exists: 'studio.err.exists',
  'bad-extension': 'studio.err.badExtension',
  'not-json': 'studio.notThemeFile',
  'not-theme': 'studio.notThemeFile',
  io: 'studio.err.io',
};

/** A sentence for an error: one of ours already is one; a backend code is looked up; anything else is a general failure. */
export function themeError(e: unknown): string {
  if (e instanceof Error) return e.message;
  const key = typeof e === 'string' ? CODES[e] : undefined;
  return t((key ?? 'studio.err.io') as 'studio.err.io');
}

/** Is `e` the backend saying a different theme already has this id? */
export const isExists = (e: unknown): boolean => e === 'exists';

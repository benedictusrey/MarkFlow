// The themes the user made or imported: kept by the backend as files, mirrored here for the gallery and for the code
// that decides which theme shows. Nothing is applied from here; `showTheme` does that.
import { themesDelete, themesList, themesSave } from '../ipc/api';
import { normalizeTheme } from './file';
import { isThemeDef, themeProblems, type ThemeDef } from './schema';
import { invalidMessage } from './errors';

export interface UserTheme {
  id: string;
  def: ThemeDef;
}

/** `loaded` flips once the list has been asked for (even if it failed), so what waits for it can go on. */
export const userThemes = $state({ list: [] as UserTheme[], loaded: false });

export const userThemeDef = (id: string): ThemeDef | undefined => (id.startsWith('user:') ? userThemes.list.find((x) => x.id === id)?.def : undefined);

const byName = (a: UserTheme, b: UserTheme) => a.def.name.localeCompare(b.def.name) || a.id.localeCompare(b.id);

export async function loadUserThemes(): Promise<void> {
  try {
    const entries = await themesList();
    userThemes.list = entries.filter((e) => typeof e.id === 'string' && e.id.startsWith('user:') && isThemeDef(e.def)).map((e) => ({ id: e.id, def: normalizeTheme(e.def as ThemeDef) })).sort(byName);
  } catch {
    userThemes.list = [];
  } finally {
    userThemes.loaded = true;
  }
}

let pending: Promise<void> | null = null;

/**
 * Read the list the first time something needs it (the gallery, the Studio, or a settings file that names a user theme)
 * and never again: the backend is only asked for what is wanted, so a start with no user theme costs nothing.
 */
export function ensureUserThemes(): Promise<void> {
  if (userThemes.loaded) return Promise.resolve();
  pending ??= loadUserThemes().finally(() => {
    pending = null;
  });
  return pending;
}

/**
 * Save `def` as a user theme; resolves to its id. A different theme with the same id is not replaced unless `replace`:
 * the backend then rejects with `exists`, and the caller asks.
 */
export async function saveUserTheme(def: ThemeDef, replace = false): Promise<string> {
  const problems = themeProblems(def);
  if (problems.length) throw new Error(invalidMessage(problems));
  const id = await themesSave(def, replace);
  userThemes.list = [...userThemes.list.filter((x) => x.id !== id), { id, def }].sort(byName);
  return id;
}

export async function deleteUserTheme(id: string): Promise<void> {
  await themesDelete(id);
  userThemes.list = userThemes.list.filter((x) => x.id !== id);
}

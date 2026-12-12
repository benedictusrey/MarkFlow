// The themes the user made or imported: kept by the backend as files, mirrored here for the gallery and for the code
// that decides which theme shows. Nothing is applied from here; `showTheme` does that.
import { themesDelete, themesList, themesSave } from '../ipc/api';
import { normalizeTheme } from './file';
import { isThemeDef, themeProblems, type ThemeDef } from './schema';
import { t } from '../i18n/t';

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

/** Save `def` as a user theme (replacing the one of the same name); resolves to its id. */
export async function saveUserTheme(def: ThemeDef): Promise<string> {
  const problems = themeProblems(def);
  if (problems.length) throw new Error(t('studio.themeInvalid', { problems: problems.slice(0, 3).join('; ') }));
  const id = await themesSave(def);
  userThemes.list = [...userThemes.list.filter((x) => x.id !== id), { id, def }].sort(byName);
  return id;
}

export async function deleteUserTheme(id: string): Promise<void> {
  await themesDelete(id);
  userThemes.list = userThemes.list.filter((x) => x.id !== id);
}

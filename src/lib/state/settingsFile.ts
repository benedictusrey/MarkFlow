// The path of settings.json, once known, so a save of that document can be told apart from any other save, and what
// follows such a save: the settings are loaded again, and a section that is not valid is named.
import { t } from '../i18n/t';
import { settingsIssues, settingsPath } from '../ipc/api';
import { describeIssues } from '../shell/backstage/settingsIssues';
import { documents } from './documents.svelte';
import { loadSettings } from './settings.svelte';

let known: string | null = null;

const same = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

export function noteSettingsFile(path: string): void {
  known = path;
}

export const isSettingsFile = (path: string | null): boolean => known !== null && path !== null && same(known, path);

/** Learn where settings.json is, so it is recognised however it was opened. */
export async function initSettingsFile(): Promise<void> {
  try {
    noteSettingsFile(await settingsPath());
  } catch {
    // Without the path the file is recognised once Advanced opens it.
  }
}

/** Refuses a write of settings.json that is not a JSON object: writing it would make the backend set the file aside. */
export function validateSettingsWrite(path: string, text: string): string | null {
  if (!isSettingsFile(path)) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return t('prefs.saveNotObject');
    return null;
  } catch (e) {
    return t('prefs.saveInvalidJson', { reason: e instanceof Error ? e.message : String(e) });
  }
}

/** Called after a document was saved: settings.json takes effect at once, and what is wrong in it is said calmly. */
export async function reloadAfterSave(doc: { path: string | null }): Promise<void> {
  if (!isSettingsFile(doc.path)) return;
  // Read before loading: loading a file that is not JSON sets it aside.
  const issues = await settingsIssues().catch(() => [] as string[]);
  await loadSettings().catch(() => {});
  if (issues.length) documents.bar = { tone: 'warning', message: describeIssues(issues) };
}

// The path of settings.json, once known, so a save of that document can be told apart from any other save, and what
// follows such a save: the settings are loaded again, and a section that is not valid is named.
import { t } from '../i18n/t';
import { settingsIssues, settingsPath } from '../ipc/api';
import { describeIssues } from '../shell/backstage/settingsIssues';
import { documents } from './documents.svelte';
import { loadSettings } from './settings.svelte';

let known: string | null = null;

/**
 * A path as compared: `\\?\UNC\` read as `\\`, any other `\\?\` prefix dropped, one separator style and no doubled
 * ones, `.` and `..` resolved but never above the root (the drive, or `\\host\share`), case ignored.
 */
export function normalisePath(p: string): string {
  let s = p.replace(/\\/g, '/');
  s = /^\/\/\?\/unc\//i.test(s) ? '//' + s.slice(8) : s.replace(/^\/\/\?\//, '');
  const unc = s.startsWith('//');
  const segs = unc ? s.slice(2).split('/').filter((seg) => seg !== '') : s.split('/');
  // For UNC the host and the share are the root; otherwise the first segment (the drive) is.
  const parts = unc ? ['', ...segs.splice(0, 2)] : [];
  const floor = unc ? 3 : 1;
  for (const seg of segs) {
    if (seg === '..') {
      if (parts.length > floor) parts.pop();
    } else if (seg !== '.' && (seg !== '' || parts.length === 0)) parts.push(seg);
  }
  return ((unc ? '/' : '') + parts.join('/')).toLowerCase();
}

const same = (a: string, b: string) => normalisePath(a) === normalisePath(b);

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

const PROFILE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** `scheme://host[:port]`, http or https, written the way a browser writes an origin (no path, no credentials, lower case). */
export function isOrigin(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 255) return false;
  try {
    const u = new URL(v);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.origin === v;
  } catch {
    return false;
  }
}

/** The `ai` section: assignments are a profile id or null, and the profiles are a list. Rust checks the same on load. */
function validateAi(ai: unknown): string | null {
  if (ai === undefined || ai === null) return null;
  if (typeof ai !== 'object' || Array.isArray(ai)) return t('prefs.aiInvalid');
  const a = ai as Record<string, unknown>;
  for (const key of ['quickProfile', 'qualityProfile']) {
    const v = a[key];
    if (v !== undefined && v !== null && !(typeof v === 'string' && PROFILE_ID.test(v))) return t('prefs.aiProfileId', { key: `ai.${key}` });
  }
  if (a.acknowledged !== undefined && !(Array.isArray(a.acknowledged) && a.acknowledged.every(isOrigin) && new Set(a.acknowledged).size === a.acknowledged.length)) return t('prefs.aiAcknowledged');
  if (a.profiles !== undefined && !Array.isArray(a.profiles)) return t('prefs.aiProfilesList');
  for (const p of (a.profiles as unknown[] | undefined) ?? []) {
    const o = p as Record<string, unknown> | null;
    const ok = o !== null && typeof o === 'object' && typeof o.id === 'string' && PROFILE_ID.test(o.id) && typeof o.name === 'string' && typeof o.baseUrl === 'string' && (o.extraHeaders === undefined || (typeof o.extraHeaders === 'object' && o.extraHeaders !== null && !Array.isArray(o.extraHeaders)));
    if (!ok) return t('prefs.aiProfileItem');
  }
  return null;
}

/** Refuses a write of settings.json that is not a JSON object: writing it would make the backend set the file aside. */
export function validateSettingsWrite(path: string, text: string): string | null {
  if (!isSettingsFile(path)) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return t('prefs.saveNotObject');
    return validateAi((value as Record<string, unknown>).ai);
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

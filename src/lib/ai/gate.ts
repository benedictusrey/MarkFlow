// What stands between a writing action and a provider (A7, A8): which profile does the work, whether the user has
// agreed to send text to its origin, and whether this document is marked "never send". Everything the ghost text and
// the result card ask before anything leaves the machine is answered here.
import { documents } from '../state/documents.svelte';
import { settings, update } from '../state/settings.svelte';
import { docPath, ignores, suggestionEnabled } from '../suggest/engine.svelte';
import { aiProfilesList, type ProfileView } from './api';
import { neverSendTick } from './neverSend.svelte';

export type ProfileKind = 'quick' | 'quality';

let views: ProfileView[] = [];

/** Read the profiles (and whether each has a key) from the backend. */
export async function refreshProfiles(): Promise<void> {
  try {
    views = await aiProfilesList();
  } catch {
    views = [];
  }
}

/**
 * Read the list again before something is sent without a click (ghost text, after its pause). It is never cached:
 * an address or a key changed in Preferences must count at once, and one local call is cheap beside a request.
 */
export async function profilesFresh(): Promise<void> {
  await refreshProfiles();
}

const usable = (p: ProfileView): boolean => p.auth.kind === 'none' || p.hasKey;

/** The profile assigned to `kind`, when it exists and can be used (it has a key, or needs none). */
export function profileFor(kind: ProfileKind): ProfileView | null {
  const id = kind === 'quick' ? settings.ai.quickProfile : settings.ai.qualityProfile;
  if (!id) return null;
  const p = views.find((v) => v.id === id);
  return p && usable(p) ? p : null;
}

/** `https://host[:port]` of a profile's address: what the user agrees to, not the path under it. */
export function originOf(p: Pick<ProfileView, 'baseUrl'>): string {
  try {
    return new URL(p.baseUrl.trim()).origin;
  } catch {
    return '';
  }
}

export function hostOf(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

export const isAcknowledged = (origin: string): boolean => origin !== '' && settings.ai.acknowledged.includes(origin);

export async function acknowledge(origin: string): Promise<void> {
  if (origin === '' || isAcknowledged(origin)) return;
  await update({ ai: { acknowledged: [...settings.ai.acknowledged, origin] } });
}

export async function revoke(origin: string): Promise<void> {
  await update({ ai: { acknowledged: settings.ai.acknowledged.filter((o) => o !== origin) } });
}

// ---- Never send to AI -------------------------------------------------------------------------------------

export const neverSendOn = (docId: string = documents.active.id): boolean => {
  void neverSendTick.n;
  return ignores.neverSend(docId);
};

/** Where the document `docId` lives on disk, or null for an untitled one. */
export const pathFor = (docId: string): string | null => docPath(docId) ?? (documents.active.id === docId ? documents.active.path : null);

export type SendCheck = 'ok' | 'never' | 'unreadable';

/**
 * May text of the document go out? The sidecar is read first (a file opened a moment ago may not have been), and when
 * it cannot be read the answer is no: an unknown flag is never taken to be off.
 */
export const SIDECAR_TIMEOUT_MS = 3000;

export async function sendCheck(docId: string): Promise<SendCheck> {
  if (ignores.neverSend(docId)) return 'never';
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A read that does not come back in time is as good as one that failed.
  const late = new Promise<boolean>((r) => (timer = setTimeout(() => r(false), SIDECAR_TIMEOUT_MS)));
  const known = await Promise.race([ignores.ensure(docId, pathFor(docId)), late]);
  clearTimeout(timer);
  if (ignores.neverSend(docId)) return 'never';
  return known ? 'ok' : 'unreadable';
}

/** The sidecar of the document on screen could not be read (reactive): its flag is unknown. */
export const sidecarUnreadable = (docId: string = documents.active.id): boolean => {
  void neverSendTick.n;
  return ignores.isUnreadable(docId);
};

/** The flag of the document on screen is not known yet (reactive): unreadable, or its new path is still being read. */
export const neverSendUnknown = (docId: string = documents.active.id): boolean => {
  void neverSendTick.n;
  return ignores.isUnknown(docId);
};

/** Turn "Never send to AI" on or off for the document on screen. */
export async function setNeverSend(on: boolean): Promise<void> {
  const doc = documents.active;
  await ignores.setNeverSend(doc.id, docPath(doc.id) ?? doc.path, on);
}

// ---- Ghost text ---------------------------------------------------------------------------------------------

/** Every setting-side condition of ghost text (A7 and R110); the profile to use, or null when it must stay silent. */
export function ghostReady(docId: string): { profileId: string; origin: string } | null {
  if (!suggestionEnabled('ai')) return null;
  const p = profileFor('quick');
  if (!p) return null;
  const origin = originOf(p);
  if (!isAcknowledged(origin) || ignores.neverSend(docId) || !ignores.isReady(docId, pathFor(docId))) return null;
  return { profileId: p.id, origin };
}

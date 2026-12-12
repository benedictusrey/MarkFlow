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
let loadedAt = 0;
/** The profile list is looked at again when it is older than this. */
export const PROFILES_FRESH_MS = 30_000;

/** Read the profiles (and whether each has a key) from the backend. */
export async function refreshProfiles(): Promise<void> {
  try {
    views = await aiProfilesList();
    loadedAt = Date.now();
  } catch {
    views = [];
  }
}

/** Fresh enough to rely on: ghost text asks after its pause, a stale list is read again first. */
export async function profilesFresh(): Promise<void> {
  if (Date.now() - loadedAt > PROFILES_FRESH_MS) await refreshProfiles();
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

/** Turn "Never send to AI" on or off for the document on screen. */
export async function setNeverSend(on: boolean): Promise<void> {
  const doc = documents.active;
  await ignores.setNeverSend(doc.id, docPath(doc.id) ?? doc.path, on);
}

// ---- Ghost text ---------------------------------------------------------------------------------------------

/** Every setting-side condition of ghost text (A7 and R110); the profile to use, or null when it must stay silent. */
export function ghostReady(docId: string): { profileId: string } | null {
  if (!suggestionEnabled('ai')) return null;
  const p = profileFor('quick');
  if (!p || !isAcknowledged(originOf(p)) || ignores.neverSend(docId)) return null;
  return { profileId: p.id };
}

// Update checks (R136). The build decides whether there is an updater at all (the user's public key and endpoint,
// README "Updates"); the user decides whether MarkFlow looks by itself when it starts. Requests go from Rust only.
import { notify } from '../commands/builtin/util';
import { t } from '../i18n/t';
import { updateCheck, updateInstall, updateStatus, type UpdateErrorKind, type UpdateFound } from '../ipc/api';
import { documents } from './documents.svelte';

export const updates = $state({ configured: false, busy: false, found: null as UpdateFound | null });

/** Learn whether this build can update; false wherever the question cannot be asked. */
export async function loadUpdateStatus(): Promise<void> {
  try {
    updates.configured = (await updateStatus()).configured;
  } catch {
    updates.configured = false;
  }
}

function errorText(e: unknown): string {
  const kind = e && typeof e === 'object' && 'kind' in e ? (String((e as { kind: unknown }).kind) as UpdateErrorKind) : 'Failed';
  const key = `update.error.${kind}`;
  const s = t(key);
  return s === key ? t('update.error.Failed') : s;
}

/**
 * Look for a newer version. `manual`: the user asked (they hear "up to date" and errors too); otherwise this is the
 * start-up check the user turned on, which speaks only when there is something to install.
 */
export async function checkForUpdates(manual: boolean): Promise<void> {
  if (!updates.configured || updates.busy) return;
  updates.busy = true;
  try {
    updates.found = await updateCheck(manual);
    if (updates.found) {
      documents.bar = { tone: 'info', message: t('update.available', { version: updates.found.version }), action: { label: t('update.install'), command: 'help.installUpdate' } };
    } else if (manual) {
      notify(t('update.upToDate'));
    }
  } catch (e) {
    if (manual) notify(errorText(e), 'error');
  } finally {
    updates.busy = false;
  }
}

/** Install what the last check found; MarkFlow closes and the new version starts. */
export async function installUpdate(): Promise<void> {
  if (!updates.found || updates.busy) return;
  updates.busy = true;
  notify(t('update.installing'));
  try {
    await updateInstall();
  } catch (e) {
    notify(errorText(e), 'error');
  } finally {
    updates.busy = false;
  }
}

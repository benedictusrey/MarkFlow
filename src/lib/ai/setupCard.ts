// The calm bars Assist shows instead of asking: the setup card (no provider yet), and notes with one way forward.
import { t } from '../i18n/t';
import { documents } from '../state/documents.svelte';

/** The setup card: calm, with one way forward (Preferences). */
export function showSetupCard(): void {
  documents.bar = { tone: 'info', message: t('assist.setup'), action: { label: t('assist.openSettings'), command: 'assist.manageProviders' } };
}

export const calm = (message: string, action?: { label: string; command: string }): void => {
  documents.bar = { tone: 'info', message, action };
};

/** The sentence for a send that was held back (the document is marked never send, or its flag could not be read). */
export const blockedText = (why: 'never' | 'unreadable'): string => t(why === 'never' ? 'assist.neverSendBar' : 'assist.neverSendUnreadable');

/** The calm bar for it: one way forward when the way is to turn the flag off. */
export function blockedBar(why: 'never' | 'unreadable'): void {
  calm(blockedText(why), why === 'never' ? { label: t('assist.neverSendTurnOff'), command: 'assist.neverSend' } : undefined);
}

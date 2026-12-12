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

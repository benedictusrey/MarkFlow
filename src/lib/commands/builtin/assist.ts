// The Assist tab. Until a provider is set up every action shows the setup card (an inline bar); Task 20
// replaces the card with the real request. Nothing here sends anything.
import { t } from '../../i18n/t';
import { documents } from '../../state/documents.svelte';
import { ui } from '../../state/ui.svelte';
import { editorShown } from '../../editor/active';
import { backstage, openBackstage } from '../../shell/backstage/backstageState.svelte';
import type { Command } from '../registry';
import { later, registerAll } from './util';

/** The setup card: calm, with one way forward (Preferences). */
export function showSetupCard(): void {
  documents.bar = { tone: 'info', message: t('assist.setup'), action: { label: t('assist.openSettings'), command: 'assist.manageProviders' } };
}

const action = (id: string, icon: string): Command => ({ id, title: t(id), icon, enabled: editorShown, run: showSetupCard });

const LANGUAGES: Array<[string, string]> = [
  ['En', 'English'], ['Es', 'Spanish'], ['Fr', 'French'], ['De', 'German'], ['It', 'Italian'], ['Pt', 'Portuguese'], ['Ja', 'Japanese'], ['Zh', 'Chinese'],
];

export function assistCommands(): Command[] {
  return [
    action('assist.improve', 'sparkles'),
    action('assist.shorten', 'minimize-2'),
    action('assist.expand', 'maximize-2'),
    action('assist.fixGrammar', 'spell-check'),
    action('assist.toneFormal', 'briefcase'),
    action('assist.toneFriendly', 'smile'),
    action('assist.toneConcise', 'scissors'),
    action('assist.toneConfident', 'zap'),
    action('assist.continue', 'pen-line'),
    action('assist.summarise', 'text-quote'),
    action('assist.outline', 'list-tree'),
    action('assist.titles', 'heading'),
    ...LANGUAGES.map(([code, name]) => ({ id: `assist.translate${code}`, title: t('assist.translateTo', { language: name }), icon: 'languages', enabled: editorShown, run: showSetupCard })),
    action('assist.ask', 'message-circle-question'),
    later('assist.profile', t('assist.profile'), 'user-round'),
    {
      id: 'assist.manageProviders',
      title: t('assist.manageProviders'),
      icon: 'settings',
      run: () => {
        backstage.section = 'ai';
        openBackstage('preferences');
      },
    },
    {
      id: 'assist.privacy',
      title: t('assist.privacy'),
      icon: 'shield-check',
      run: () => {
        ui.dialog = 'privacy';
      },
    },
  ];
}

export const registerAssistCommands = (): (() => void) => registerAll(assistCommands());

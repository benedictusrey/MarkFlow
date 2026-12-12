// The Assist tab (A6): rewrite, tone, continue, summarise, outline, titles, translate and Ask, plus the provider
// group. Each action opens a result card under the text (ai/assist.svelte.ts); until a provider is set up it shows the
// setup card instead. Nothing is sent without a click.
import { discardCard, runAction, showSetupCard, type ActionDef } from '../../ai/assist.svelte';
import { stopAsk } from '../../ai/ask.svelte';
import { neverSendOn, profileFor, refreshProfiles, setNeverSend } from '../../ai/gate';
import { editorEditable, editorShown } from '../../editor/active';
import { t } from '../../i18n/t';
import { backstage, openBackstage } from '../../shell/backstage/backstageState.svelte';
import { showPanel } from '../../state/sidebar.svelte';
import { visibleSurface } from '../../suggest/surfaces';
import { ui } from '../../state/ui.svelte';
import type { Command } from '../registry';
import { later, registerAll } from './util';

export { showSetupCard };

const action = (id: string, icon: string, def: Omit<ActionDef, 'titleKey'>): Command => ({
  id,
  title: t(id),
  icon,
  enabled: editorEditable,
  run: () => runAction({ titleKey: id, ...def }),
});

const rewrite = (id: string, icon: string, a: ActionDef['action']): Command => action(id, icon, { action: a, mode: 'replace' });

const LANGUAGES: Array<[string, string]> = [
  ['En', 'English'], ['Es', 'Spanish'], ['Fr', 'French'], ['De', 'German'], ['It', 'Italian'], ['Pt', 'Portuguese'], ['Ja', 'Japanese'], ['Zh', 'Chinese'],
];

export function assistCommands(): Command[] {
  return [
    rewrite('assist.improve', 'sparkles', 'improve'),
    rewrite('assist.shorten', 'minimize-2', 'shorten'),
    rewrite('assist.expand', 'maximize-2', 'expand'),
    rewrite('assist.fixGrammar', 'spell-check', 'fixGrammar'),
    rewrite('assist.toneFormal', 'briefcase', 'toneFormal'),
    rewrite('assist.toneFriendly', 'smile', 'toneFriendly'),
    rewrite('assist.toneConcise', 'scissors', 'toneConcise'),
    rewrite('assist.toneConfident', 'zap', 'toneConfident'),
    action('assist.continue', 'pen-line', { action: 'continue', mode: 'insertAt' }),
    action('assist.summarise', 'text-quote', { action: 'summarise', mode: 'below' }),
    action('assist.outline', 'list-tree', { action: 'outline', mode: 'below' }),
    action('assist.titles', 'heading', { action: 'titles', mode: 'below' }),
    ...LANGUAGES.map(
      ([code, name]): Command => ({
        id: `assist.translate${code}`,
        title: t('assist.translateTo', { language: name }),
        icon: 'languages',
        enabled: editorEditable,
        run: () => runAction({ titleKey: 'assist.translateTo', titleArgs: { language: name }, action: 'translate', mode: 'replace', language: name }),
      }),
    ),
    {
      id: 'assist.ask',
      title: t('assist.ask'),
      icon: 'message-circle-question',
      enabled: editorShown,
      run: async () => {
        await refreshProfiles();
        if (!profileFor('quality')) return showSetupCard();
        showPanel('assist');
      },
    },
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
    {
      id: 'assist.neverSend',
      title: t('assist.neverSend'),
      icon: 'eye-off',
      checked: () => neverSendOn(),
      run: async () => {
        const on = !neverSendOn();
        await setNeverSend(on);
        // A card or ghost text that is up for this document goes with it: nothing more is asked of the provider.
        if (on) {
          discardCard(false);
          stopAsk();
          const surface = visibleSurface();
          if (surface?.kind === 'ghost') surface.dismiss();
        }
      },
    },
  ];
}

export const registerAssistCommands = (): (() => void) => registerAll(assistCommands());

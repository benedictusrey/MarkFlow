import { t } from '../../i18n/t';
import { ui, type DialogKind } from '../../state/ui.svelte';
import type { Command } from '../registry';
import { later, registerAll } from './util';

const dialog = (id: string, icon: string, kind: DialogKind): Command => ({
  id,
  title: t(id),
  icon,
  run: () => {
    ui.dialog = kind;
  },
});

export function helpCommands(): Command[] {
  return [
    dialog('help.markdownGuide', 'book-open-text', 'guide'),
    dialog('help.shortcuts', 'keyboard', 'shortcuts'),
    dialog('help.whatsNew', 'party-popper', 'whatsnew'),
    later('help.checkUpdates', t('help.checkUpdates'), 'refresh-cw'),
    later('help.reportIssue', t('help.reportIssue'), 'bug'),
    later('help.about', t('help.about'), 'info'),
  ];
}

export const registerHelpCommands = (): (() => void) => registerAll(helpCommands());

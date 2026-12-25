import { t } from '../../i18n/t';
import { openDialog, type DialogKind } from '../../state/ui.svelte';
import type { Command } from '../registry';
import { checkForUpdates, installUpdate, updates } from '../../state/updates.svelte';
import { openExternal } from '../../ipc/api';
import { NOT_YET, registerAll } from './util';

const ISSUES_URL = 'https://github.com/benedictusrey/MarkFlow/issues';

const dialog = (id: string, icon: string, kind: DialogKind): Command => ({
  id,
  title: t(id),
  icon,
  run: () => {
    openDialog(kind);
  },
});

export function helpCommands(): Command[] {
  return [
    dialog('help.markdownGuide', 'book-open-text', 'guide'),
    dialog('help.shortcuts', 'keyboard', 'shortcuts'),
    dialog('help.whatsNew', 'party-popper', 'whatsnew'),
    {
      // R136: disabled until the build carries the user's update key and endpoint (README, "Updates").
      id: 'help.checkUpdates',
      title: t('help.checkUpdates'),
      icon: 'refresh-cw',
      enabled: () => updates.configured && !updates.busy,
      disabledReason: () => (updates.configured ? undefined : NOT_YET()),
      run: () => checkForUpdates(true),
    },
    {
      id: 'help.installUpdate',
      title: t('help.installUpdate'),
      icon: 'download',
      when: () => updates.found !== null,
      enabled: () => updates.found !== null && !updates.busy,
      run: () => installUpdate(),
    },
    { id: 'help.reportIssue', title: t('help.reportIssue'), icon: 'bug', run: () => void openExternal(ISSUES_URL) },
  ];
}

export const registerHelpCommands = (): (() => void) => registerAll(helpCommands());

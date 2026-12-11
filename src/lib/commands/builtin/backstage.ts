// The File backstage and what it adds to the registry: opening it (on a page), Preferences, History, About,
// and the plain text export. The view is fetched the first time it is opened.
import { t } from '../../i18n/t';
import { openBackstage } from '../../shell/backstage/backstageState.svelte';
import type { Command } from '../registry';
import { registerAll } from './util';

export function backstageCommands(): Command[] {
  return [
    { id: 'backstage.open', title: t('backstage.open'), icon: 'folder-open', run: (_ctx, page) => openBackstage(page) },
    { id: 'backstage.preferences', title: t('backstage.preferences'), icon: 'settings', keys: ['Mod-,'], run: () => openBackstage('preferences') },
    { id: 'backstage.history', title: t('backstage.history'), icon: 'history', run: () => openBackstage('history') },
    { id: 'help.about', title: t('help.about'), icon: 'info', run: () => openBackstage('about') },
    {
      id: 'export.text',
      title: t('export.text'),
      icon: 'file-text',
      run: async () => void (await (await import('../../shell/backstage/exportText')).exportPlainText()),
    },
  ];
}

export const registerBackstageCommands = (): (() => void) => registerAll(backstageCommands());

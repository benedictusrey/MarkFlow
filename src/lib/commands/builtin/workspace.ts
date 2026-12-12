// The folder commands: the sidebar panels, folder search, the command palette and quick open.
import { t } from '../../i18n/t';
import { openPicker } from '../../state/picker.svelte';
import { settings } from '../../state/settings.svelte';
import { showPanel, sidebar, togglePanel } from '../../state/sidebar.svelte';
import { closeFolder, refresh, workspace } from '../../state/workspace.svelte';
import type { Command } from '../registry';
import { registerAll } from './util';

const shown = (panel: 'explorer' | 'outline' | 'search' | 'review' | 'assist') => () => settings.ui.sidebar.open && settings.ui.sidebar.panel === panel;
const hasFolder = () => workspace.root !== null;

export function workspaceCommands(): Command[] {
  return [
    { id: 'view.explorer', title: t('view.explorer'), icon: 'folder-tree', keys: ['Mod-Shift-e'], checked: shown('explorer'), run: () => togglePanel('explorer') },
    { id: 'view.outline', title: t('view.outline'), icon: 'list-tree', keys: ['Mod-Shift-o'], checked: shown('outline'), run: () => togglePanel('outline') },
    { id: 'search.folder', title: t('search.folder'), icon: 'folder-search', keys: ['Mod-Shift-f'], checked: shown('search'), run: () => showPanel('search') },
    // Alt+Q is shown first (the title bar's search box says it); Ctrl+Shift+P works as well.
    { id: 'palette.open', title: t('palette.open'), icon: 'terminal', keys: ['Alt-q', 'Mod-Shift-p'], run: () => openPicker('palette') },
    { id: 'quickOpen.open', title: t('quickOpen.open'), icon: 'file-search', keys: ['Mod-p'], run: () => openPicker('quick') },
    {
      id: 'explorer.newFile',
      title: t('explorer.newFile'),
      icon: 'file-plus',
      when: hasFolder,
      run: () => {
        showPanel('explorer', false);
        sidebar.entryRequest = { mode: 'file' };
      },
    },
    {
      id: 'explorer.newFolder',
      title: t('explorer.newFolder'),
      icon: 'folder-plus',
      when: hasFolder,
      run: () => {
        showPanel('explorer', false);
        sidebar.entryRequest = { mode: 'folder' };
      },
    },
    { id: 'explorer.refresh', title: t('explorer.refresh'), icon: 'refresh-cw', when: hasFolder, run: () => void refresh() },
    { id: 'file.closeFolder', title: t('explorer.closeFolder'), icon: 'x', when: hasFolder, run: () => void closeFolder() },
  ];
}

export const registerWorkspaceCommands = (): (() => void) => registerAll(workspaceCommands());

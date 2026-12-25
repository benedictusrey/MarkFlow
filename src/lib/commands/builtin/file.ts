import { t } from '../../i18n/t';
import { closeWindow } from '../../ipc/api';
import { documents } from '../../state/documents.svelte';
import { pickFolder } from '../../state/workspace.svelte';
import { setMode } from '../../state/ui.svelte';
import { register, type Command } from '../registry';

const hasPath = () => documents.active.path !== null;

/** A new document is there to be written: Preview would show an empty page. */
function newDocument(): void {
  documents.newUntitled();
  setMode('markdown');
}

const others = () => documents.list.some((d) => d.id !== documents.activeId && !d.pinned);

export function fileCommands(): Command[] {
  return [
    { id: 'file.new', title: t('file.new'), icon: 'file-plus', keys: ['Mod-n'], run: newDocument },
    { id: 'file.open', title: t('file.open'), icon: 'folder-open', keys: ['Mod-o'], run: async () => void (await documents.open()) },
    { id: 'file.openFolder', title: t('file.openFolder'), icon: 'folder', run: async () => void (await pickFolder()) },
    { id: 'file.save', title: t('file.save'), icon: 'save', keys: ['Mod-s'], run: async () => void (await documents.save(documents.active.id)) },
    {
      id: 'file.saveAs',
      title: t('file.saveAs'),
      icon: 'save',
      keys: ['Mod-Shift-s'],
      run: async () => void (await documents.saveAs(documents.active.id)),
    },
    { id: 'file.saveAll', title: t('file.saveAll'), icon: 'save-all', run: async () => void (await documents.saveAll()) },
    { id: 'file.saveCopy', title: t('file.saveCopy'), icon: 'copy', run: async () => void (await documents.saveCopy(documents.active.id)) },
    {
      id: 'file.revert',
      title: t('file.revert'),
      icon: 'undo',
      enabled: hasPath,
      run: async () => void (await documents.revert(documents.active.id)),
    },
    { id: 'file.close', title: t('file.close'), icon: 'x', keys: ['Mod-w'], run: async () => void (await documents.close(documents.active.id)) },
    { id: 'file.reopenClosed', title: t('file.reopenClosed'), icon: 'history', keys: ['Mod-Shift-t'], enabled: () => documents.closed.length > 0, run: async () => void (await documents.reopenClosed()) },
    { id: 'file.pin', title: t('file.pin'), icon: 'pin', checked: () => documents.active.pinned, run: () => documents.togglePin(documents.active.id) },
    { id: 'file.closeOthers', title: t('file.closeOthers'), icon: 'x', enabled: others, run: async () => void (await documents.closeOthers(documents.active.id)) },
    { id: 'file.closeAll', title: t('file.closeAll'), run: async () => void (await documents.closeAll()) },
    {
      id: 'file.exit',
      title: t('file.exit'),
      icon: 'log-out',
      run: async () => {
        if (await documents.requestQuit()) await closeWindow();
      },
    },
  ];
}

/** Register every File command; returns a function that removes them again. */
export function registerFileCommands(): () => void {
  const offs = fileCommands().map(register);
  return () => offs.forEach((off) => off());
}

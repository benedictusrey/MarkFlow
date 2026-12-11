// Commands whose behaviour belongs to a later task. They are registered now so the ribbon, the shortcut list and
// the palette know them; each is disabled and says why.
import { t } from '../../i18n/t';
import type { Command } from '../registry';
import { later, registerAll } from './util';

export function laterCommands(): Command[] {
  return [
    later('view.explorer', t('view.explorer'), 'folder-tree', ['Mod-Shift-e']),
    later('view.outline', t('view.outline'), 'list-tree', ['Mod-Shift-o']),
    later('view.themes', t('view.themes'), 'palette'),
    later('view.themeStudio', t('view.themeStudio'), 'paintbrush'),
    later('palette.open', t('palette.open'), 'terminal'),
    later('quickOpen.open', t('quickOpen.open'), 'file-search', ['Mod-p']),
    later('file.print', t('file.print'), 'printer', ['Mod-Alt-p']),
    later('export.html', t('export.html'), 'file-code'),
    later('export.pdf', t('export.pdf'), 'file-text'),
    later('export.docx', t('export.docx'), 'file-type'),
    later('export.text', t('export.text'), 'file-text'),
    later('backstage.open', t('backstage.open'), 'folder-open'),
    later('backstage.preferences', t('backstage.preferences'), 'settings', ['Mod-,']),
    later('backstage.history', t('backstage.history'), 'history'),
  ];
}

export const registerLaterCommands = (): (() => void) => registerAll(laterCommands());

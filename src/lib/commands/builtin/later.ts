// Commands whose behaviour belongs to a later task. They are registered now so the ribbon, the shortcut list and
// the palette know them; each is disabled and says why.
import { t } from '../../i18n/t';
import type { Command } from '../registry';
import { later, registerAll } from './util';

export function laterCommands(): Command[] {
  return [
    later('view.themes', t('view.themes'), 'palette'),
    later('view.themeStudio', t('view.themeStudio'), 'paintbrush'),
    later('file.print', t('file.print'), 'printer', ['Mod-Alt-p']),
    later('export.html', t('export.html'), 'file-code'),
    later('export.pdf', t('export.pdf'), 'file-text'),
    later('export.docx', t('export.docx'), 'file-type'),
  ];
}

export const registerLaterCommands = (): (() => void) => registerAll(laterCommands());

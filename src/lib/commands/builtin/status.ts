// What the status bar items do. Each button runs one of these, so the palette and shortcuts can reach the same menus.
import { t } from '../../i18n/t';
import { ui, type StatusMenu } from '../../state/ui.svelte';
import { register, type Command } from '../registry';

const toggle = (menu: StatusMenu) => () => {
  ui.statusMenu = ui.statusMenu === menu ? null : menu;
};

export function statusCommands(): Command[] {
  return [
    { id: 'status.stats', title: t('stats.title'), icon: 'bar-chart', checked: () => ui.statusMenu === 'stats', run: toggle('stats') },
    { id: 'status.encoding', title: t('encoding.menu'), checked: () => ui.statusMenu === 'encoding', run: toggle('encoding') },
    { id: 'status.eol', title: t('eol.menu'), checked: () => ui.statusMenu === 'eol', run: toggle('eol') },
  ];
}

/** Register the status bar commands; returns a function that removes them again. */
export function registerStatusCommands(): () => void {
  const offs = statusCommands().map(register);
  return () => offs.forEach((off) => off());
}

import { t } from '../../i18n/t';
import { toggleRibbonCollapse } from '../../shell/ribbon/mode';
import { settings } from '../../state/settings.svelte';
import { toggleMode, ui } from '../../state/ui.svelte';
import { register, type Command } from '../registry';

export function viewCommands(): Command[] {
  return [
    {
      id: 'view.toggleMode',
      title: t('view.toggleMode'),
      icon: 'book-open',
      keys: ['Mod-e'],
      checked: () => ui.mode === 'preview',
      run: (ctx) => toggleMode(ctx.source === 'shortcut' ? 'shortcut' : 'pointer'),
    },
    {
      id: 'view.split',
      title: t('view.split'),
      icon: 'columns-2',
      keys: ['Mod-\\'],
      checked: () => ui.split,
      run: () => {
        ui.split = !ui.split;
      },
    },
    {
      id: 'view.lock',
      title: t('view.lock'),
      icon: 'lock',
      checked: () => ui.locked,
      run: () => {
        ui.locked = !ui.locked;
      },
    },
    {
      id: 'view.toggleRibbon',
      title: t('view.toggleRibbon'),
      icon: 'chevron-up',
      keys: ['Mod-F1'],
      checked: () => settings.ui.ribbonMode === 'autoHide',
      run: toggleRibbonCollapse,
    },
  ];
}

/** Register the View > Mode commands; returns a function that removes them again. */
export function registerViewCommands(): () => void {
  const offs = viewCommands().map(register);
  return () => {
    offs.forEach((off) => off());
  };
}

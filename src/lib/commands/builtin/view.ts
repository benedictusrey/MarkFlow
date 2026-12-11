import { t } from '../../i18n/t';
import { toggleMode, ui } from '../../state/ui.svelte';
import { register, type Command } from '../registry';

/** A shortcut press and the command it runs arrive in the same task; a menu click has no key just before it. */
const BY_KEY_MS = 50;
let lastKey = -Infinity;
const noteKey = () => {
  lastKey = performance.now();
};

export function viewCommands(): Command[] {
  return [
    {
      id: 'view.toggleMode',
      title: t('view.toggleMode'),
      icon: 'book-open',
      keys: ['Mod-e'],
      checked: () => ui.mode === 'preview',
      run: () => toggleMode({ instant: performance.now() - lastKey < BY_KEY_MS }),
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
  ];
}

/** Register the View > Mode commands; returns a function that removes them again. */
export function registerViewCommands(): () => void {
  window.addEventListener('keydown', noteKey, true);
  const offs = viewCommands().map(register);
  return () => {
    window.removeEventListener('keydown', noteKey, true);
    offs.forEach((off) => off());
  };
}

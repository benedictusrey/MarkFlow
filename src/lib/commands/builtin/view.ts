import { t } from '../../i18n/t';
import { closeBackstage } from '../../shell/backstage/backstageState.svelte';
import { toggleRibbonCollapse } from '../../shell/ribbon/mode';
import { toggleFullscreen } from '../../ipc/api';
import { settings, update } from '../../state/settings.svelte';
import { openPopup, toggleMode, ui } from '../../state/ui.svelte';
import { rememberOpener } from '../../theme/studioOpener';
import { register, type Command } from '../registry';

export const ZOOM_MIN = 10;
export const ZOOM_MAX = 32;
export const ZOOM_STEP = 2;
export const ZOOM_DEFAULT = 16;

const zoomTo = (px: number) => update({ editor: { fontSize: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, px)) } });

type EditorFlag = 'focusMode' | 'typewriter' | 'lineNumbers' | 'wordWrap' | 'readableWidth' | 'syntaxMarks';
/** A View switch kept in the settings: the editor follows the setting, no restart and no new editor. */
const flag = (id: string, key: EditorFlag, icon: string): Command => ({
  id,
  title: t(id),
  icon,
  checked: () => settings.editor[key],
  run: () => update({ editor: { [key]: !settings.editor[key] } }),
});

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
    flag('view.focusMode', 'focusMode', 'focus'),
    flag('view.typewriter', 'typewriter', 'align-vertical-justify-center'),
    {
      id: 'view.fullscreen',
      title: t('view.fullscreen'),
      icon: 'maximize',
      keys: ['F11'],
      run: () => void toggleFullscreen(),
    },
    {
      id: 'view.zen',
      title: t('view.zen'),
      icon: 'sparkle',
      checked: () => ui.zen,
      run: () => {
        ui.zen = !ui.zen;
      },
    },
    // Escape leaves Zen; anywhere else it is not ours.
    { id: 'view.exitZen', title: t('view.exitZen'), icon: 'minimize', keys: ['Escape'], when: () => ui.zen, run: () => void (ui.zen = false) },
    flag('view.lineNumbers', 'lineNumbers', 'list-ordered'),
    flag('view.syntaxMarks', 'syntaxMarks', 'hash'),
    flag('view.wordWrap', 'wordWrap', 'text-wrap'),
    flag('view.readableWidth', 'readableWidth', 'between-vertical-start'),
    {
      id: 'view.zoomIn',
      title: t('view.zoomIn'),
      icon: 'zoom-in',
      keys: ['Mod-='],
      enabled: () => settings.editor.fontSize < ZOOM_MAX,
      run: () => zoomTo(settings.editor.fontSize + ZOOM_STEP),
    },
    {
      id: 'view.zoomOut',
      title: t('view.zoomOut'),
      icon: 'zoom-out',
      keys: ['Mod--'],
      enabled: () => settings.editor.fontSize > ZOOM_MIN,
      run: () => zoomTo(settings.editor.fontSize - ZOOM_STEP),
    },
    { id: 'view.zoomReset', title: t('view.zoomReset'), icon: 'rotate-ccw', keys: ['Mod-Alt-0'], run: () => zoomTo(ZOOM_DEFAULT) },
    { id: 'view.themes', title: t('view.themes'), icon: 'palette', run: () => openPopup('themes') },
    {
      id: 'view.themeStudio',
      title: t('view.themeStudio'),
      icon: 'paintbrush',
      // From Preferences the File backstage is up: it goes first, so the Studio is not behind it.
      run: () => {
        rememberOpener();
        closeBackstage();
        ui.dialog = 'themeStudio';
      },
    },
    {
      id: 'view.followSystem',
      title: t('view.followSystem'),
      icon: 'sun-moon',
      checked: () => settings.theme.followSystem,
      run: () => update({ theme: { followSystem: !settings.theme.followSystem } }),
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

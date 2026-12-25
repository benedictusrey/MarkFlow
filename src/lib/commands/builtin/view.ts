import { t } from '../../i18n/t';
import { closeBackstage } from '../../shell/backstage/backstageState.svelte';
import { toggleRibbonCollapse } from '../../shell/ribbon/mode';
import { toggleFullscreen } from '../../ipc/api';
import { clamp, PREVIEW_SIZE } from '../../state/look';
import { settings, update, type PageWidth } from '../../state/settings.svelte';
import { openDialog, openPopup, toggleMode, ui } from '../../state/ui.svelte';
import { register, type Command } from '../registry';

export const ZOOM_MIN = 10;
export const ZOOM_MAX = 32;
export const ZOOM_STEP = 2;
export const ZOOM_DEFAULT = 16;

/** Zoom changes the text of the page that is showing: the preview on its own, the editor otherwise. */
const reading = () => ui.mode === 'preview' && !ui.split;
const zoomed = () => (reading() ? { px: settings.preview.fontSize, ...PREVIEW_SIZE } : { px: settings.editor.fontSize, min: ZOOM_MIN, max: ZOOM_MAX, default: ZOOM_DEFAULT });
function zoomTo(px: number): Promise<void> {
  const { min, max } = zoomed();
  const fontSize = clamp(px, min, max);
  return update(reading() ? { preview: { fontSize } } : { editor: { fontSize } });
}

const pageWidth = (width: PageWidth): Command => ({
  id: `view.width.${width}`,
  title: t(`view.width.${width}`),
  icon: 'between-vertical-start',
  checked: () => settings.preview.width === width,
  run: () => update({ preview: { width } }),
});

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
      enabled: () => zoomed().px < zoomed().max,
      run: () => zoomTo(zoomed().px + ZOOM_STEP),
    },
    {
      id: 'view.zoomOut',
      title: t('view.zoomOut'),
      icon: 'zoom-out',
      keys: ['Mod--'],
      enabled: () => zoomed().px > zoomed().min,
      run: () => zoomTo(zoomed().px - ZOOM_STEP),
    },
    { id: 'view.zoomReset', title: t('view.zoomReset'), icon: 'rotate-ccw', keys: ['Mod-Alt-0'], run: () => zoomTo(zoomed().default) },
    {
      id: 'view.pageView',
      title: t('view.pageView'),
      icon: 'file-text',
      checked: () => settings.preview.page,
      run: () => update({ preview: { page: !settings.preview.page } }),
    },
    ...(['narrow', 'normal', 'wide', 'full'] as const).map(pageWidth),
    { id: 'view.themes', title: t('view.themes'), icon: 'palette', run: () => openPopup('themes') },
    {
      id: 'view.themeStudio',
      title: t('view.themeStudio'),
      icon: 'paintbrush',
      // From Preferences the File backstage is up: it goes first, so the Studio is not behind it.
      run: () => {
        openDialog('themeStudio');
        closeBackstage();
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

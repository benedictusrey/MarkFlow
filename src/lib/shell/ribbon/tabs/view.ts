import type { RibbonTabDef } from '../types';

// View (A6).
export const viewTab: RibbonTabDef = {
  id: 'view',
  label: 'ribbon.tab.view',
  keyTip: 'W',
  groups: [
    {
      id: 'mode',
      label: 'ribbon.group.mode',
      priority: 6,
      icon: 'book-open',
      items: [
        { kind: 'button', command: 'view.toggleMode', size: 'large', keyTip: 'M', label: 'ribbon.item.markdownPreview' },
        { kind: 'button', command: 'view.split', size: 'large', keyTip: 'S' },
        { kind: 'button', command: 'view.lock', size: 'large', keyTip: 'L' },
      ],
    },
    {
      id: 'focus',
      label: 'ribbon.group.focus',
      priority: 5,
      icon: 'focus',
      items: [
        { kind: 'button', command: 'view.focusMode', keyTip: 'FO' },
        { kind: 'button', command: 'view.typewriter', keyTip: 'TW' },
        { kind: 'button', command: 'view.fullscreen', keyTip: 'FS' },
        { kind: 'button', command: 'view.zen', keyTip: 'ZN' },
      ],
    },
    {
      id: 'show',
      label: 'ribbon.group.show',
      priority: 3,
      icon: 'list-ordered',
      items: [
        { kind: 'button', command: 'view.explorer', keyTip: 'E' },
        { kind: 'button', command: 'view.outline', keyTip: 'O' },
        { kind: 'button', command: 'view.lineNumbers', keyTip: 'N' },
        { kind: 'button', command: 'view.syntaxMarks', keyTip: 'X' },
        { kind: 'button', command: 'view.wordWrap', keyTip: 'WW' },
        { kind: 'button', command: 'view.readableWidth', keyTip: 'RW' },
      ],
    },
    {
      id: 'page',
      label: 'ribbon.group.page',
      priority: 2,
      icon: 'file-text',
      items: [
        { kind: 'button', command: 'view.pageView', keyTip: 'PV' },
        { kind: 'dropdown', label: 'view.width', icon: 'between-vertical-start', keyTip: 'PW', items: ['view.width.narrow', 'view.width.normal', 'view.width.wide', 'view.width.full'] },
      ],
    },
    {
      id: 'zoom',
      label: 'ribbon.group.zoom',
      priority: 2,
      icon: 'zoom-in',
      items: [
        { kind: 'button', command: 'view.zoomIn', keyTip: 'ZI' },
        { kind: 'button', command: 'view.zoomOut', keyTip: 'ZO' },
        { kind: 'button', command: 'view.zoomReset', keyTip: 'ZR' },
      ],
    },
    {
      id: 'appearance',
      label: 'ribbon.group.appearance',
      priority: 1,
      icon: 'palette',
      items: [
        { kind: 'button', command: 'view.themes', keyTip: 'TH' },
        { kind: 'button', command: 'view.followSystem', keyTip: 'FY' },
        { kind: 'button', command: 'view.themeStudio', keyTip: 'TS' },
      ],
    },
  ],
};

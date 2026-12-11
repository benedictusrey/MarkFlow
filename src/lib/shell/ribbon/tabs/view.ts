import type { RibbonTabDef } from '../types';

// View (A6): the Mode group. Focus, Show, Zoom and Appearance follow in Task 13.
export const viewTab: RibbonTabDef = {
  id: 'view',
  label: 'ribbon.tab.view',
  keyTip: 'W',
  groups: [
    {
      id: 'mode',
      label: 'ribbon.group.mode',
      priority: 3,
      icon: 'book-open',
      items: [
        { kind: 'button', command: 'view.toggleMode', size: 'large', keyTip: 'M', label: 'ribbon.item.markdownPreview' },
        { kind: 'button', command: 'view.split', size: 'large', keyTip: 'S' },
        { kind: 'button', command: 'view.lock', size: 'large', keyTip: 'L' },
      ],
    },
  ],
};

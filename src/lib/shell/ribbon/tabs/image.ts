import type { RibbonTabDef } from '../types';

// The Image tab appears while the caret is inside an image.
export const imageTab: RibbonTabDef = {
  id: 'image',
  label: 'ribbon.tab.image',
  keyTip: 'JI',
  contextual: (ctx) => ctx.kinds.has('image'),
  groups: [
    {
      id: 'imageTools',
      label: 'ribbon.group.imageTools',
      priority: 1,
      icon: 'image',
      items: [
        { kind: 'button', command: 'image.editAlt', size: 'large', keyTip: 'A' },
        { kind: 'button', command: 'image.resize', size: 'large', keyTip: 'S' },
        { kind: 'button', command: 'image.openFile', size: 'large', keyTip: 'O' },
        { kind: 'button', command: 'image.reveal', size: 'large', keyTip: 'R' },
      ],
    },
  ],
};

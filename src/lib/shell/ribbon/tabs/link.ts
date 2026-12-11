import type { RibbonTabDef } from '../types';

// The Link tab appears while the caret is inside a link.
export const linkTab: RibbonTabDef = {
  id: 'link',
  label: 'ribbon.tab.link',
  keyTip: 'JL',
  contextual: (ctx) => ctx.kinds.has('link'),
  groups: [
    {
      id: 'linkTools',
      label: 'ribbon.group.linkTools',
      priority: 1,
      icon: 'link',
      items: [
        { kind: 'button', command: 'link.open', size: 'large', keyTip: 'O' },
        { kind: 'button', command: 'link.edit', size: 'large', keyTip: 'E' },
        { kind: 'button', command: 'link.unlink', size: 'large', keyTip: 'U' },
        { kind: 'button', command: 'link.check', size: 'large', keyTip: 'C' },
      ],
    },
  ],
};

import type { RibbonTabDef } from '../types';

// Insert (A6): what exists today. Footnotes, images, math, Mermaid, details and front matter follow in Task 13.
export const insertTab: RibbonTabDef = {
  id: 'insert',
  label: 'ribbon.tab.insert',
  keyTip: 'N',
  groups: [
    {
      id: 'links',
      label: 'ribbon.group.links',
      priority: 3,
      icon: 'link',
      items: [{ kind: 'button', command: 'insert.link', size: 'large', keyTip: 'K' }],
    },
    {
      id: 'tables',
      label: 'ribbon.group.tables',
      priority: 4,
      icon: 'table',
      items: [{ kind: 'button', command: 'insert.table', size: 'large', keyTip: 'T' }],
    },
    {
      id: 'blocks',
      label: 'ribbon.group.blocks',
      priority: 2,
      icon: 'square-code',
      items: [
        { kind: 'button', command: 'insert.codeBlock', keyTip: 'C' },
        { kind: 'button', command: 'insert.horizontalRule', keyTip: 'R' },
      ],
    },
  ],
};

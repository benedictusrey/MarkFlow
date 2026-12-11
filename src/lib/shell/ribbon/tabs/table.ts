import type { RibbonTabDef } from '../types';

// The Table tab appears while the caret is inside a table (A6, contextual). Row and column commands, alignment,
// sort and CSV conversion follow in Task 13.
export const tableTab: RibbonTabDef = {
  id: 'table',
  label: 'ribbon.tab.table',
  keyTip: 'JT',
  contextual: (ctx) => ctx.kinds.has('table'),
  groups: [
    {
      id: 'tableTools',
      label: 'ribbon.group.tableTools',
      priority: 1,
      icon: 'table-properties',
      items: [{ kind: 'button', command: 'format.formatTable', size: 'large', keyTip: 'F' }],
    },
  ],
};

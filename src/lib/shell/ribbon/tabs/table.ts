import type { RibbonTabDef } from '../types';

// The Table tab appears while the caret is inside a table (A6, contextual).
export const tableTab: RibbonTabDef = {
  id: 'table',
  label: 'ribbon.tab.table',
  keyTip: 'JT',
  contextual: (ctx) => ctx.kinds.has('table'),
  groups: [
    {
      id: 'rowsColumns',
      label: 'ribbon.group.rowsColumns',
      priority: 3,
      icon: 'rows-3',
      items: [
        { kind: 'button', command: 'table.insertRowAbove', keyTip: 'RA' },
        { kind: 'button', command: 'table.insertRowBelow', keyTip: 'RB' },
        { kind: 'button', command: 'table.insertColumnLeft', keyTip: 'CL' },
        { kind: 'button', command: 'table.insertColumnRight', keyTip: 'CR' },
        { kind: 'button', command: 'table.deleteRow', keyTip: 'DR' },
        { kind: 'button', command: 'table.deleteColumn', keyTip: 'DC' },
        { kind: 'button', command: 'table.deleteTable', keyTip: 'DT' },
      ],
    },
    {
      id: 'align',
      label: 'ribbon.group.alignment',
      priority: 2,
      icon: 'text-align-start',
      items: [
        { kind: 'button', command: 'table.alignLeft', keyTip: 'AL' },
        { kind: 'button', command: 'table.alignCenter', keyTip: 'AC' },
        { kind: 'button', command: 'table.alignRight', keyTip: 'AR' },
      ],
    },
    {
      id: 'tableTools',
      label: 'ribbon.group.tableTools',
      priority: 1,
      icon: 'table-properties',
      items: [
        { kind: 'button', command: 'format.formatTable', size: 'large', keyTip: 'F' },
        { kind: 'button', command: 'table.sortAsc', keyTip: 'SA' },
        { kind: 'button', command: 'table.sortDesc', keyTip: 'SD' },
        { kind: 'button', command: 'table.toCsv', keyTip: 'V' },
      ],
    },
  ],
};

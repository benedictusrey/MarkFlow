import type { RibbonTabDef } from '../types';

// Home (A6). Items whose command is not registered yet are left out when the ribbon is drawn; Task 13 adds the rest.
export const homeTab: RibbonTabDef = {
  id: 'home',
  label: 'ribbon.tab.home',
  keyTip: 'H',
  groups: [
    {
      id: 'clipboard',
      label: 'ribbon.group.clipboard',
      priority: 2,
      icon: 'clipboard-type',
      items: [{ kind: 'button', command: 'edit.pastePlain', size: 'large', keyTip: 'V' }],
    },
    {
      id: 'text',
      label: 'ribbon.group.text',
      priority: 4,
      icon: 'bold',
      items: [
        { kind: 'button', command: 'format.bold', keyTip: 'B' },
        { kind: 'button', command: 'format.italic', keyTip: 'I' },
        { kind: 'button', command: 'format.strikethrough', keyTip: 'S' },
        { kind: 'button', command: 'format.code' },
        { kind: 'button', command: 'format.highlight' },
        { kind: 'button', command: 'format.clear' },
      ],
    },
    {
      id: 'paragraph',
      label: 'ribbon.group.paragraph',
      priority: 3,
      icon: 'pilcrow',
      items: [
        {
          kind: 'dropdown',
          label: 'ribbon.style',
          icon: 'pilcrow',
          keyTip: 'Y',
          items: ['format.heading0', 'format.heading1', 'format.heading2', 'format.heading3', 'format.heading4', 'format.heading5', 'format.heading6'],
        },
        { kind: 'button', command: 'format.bulletList' },
        { kind: 'button', command: 'format.orderedList' },
        { kind: 'button', command: 'format.taskList' },
        { kind: 'button', command: 'format.outdent' },
        { kind: 'button', command: 'format.indent' },
        { kind: 'button', command: 'format.blockquote' },
      ],
    },
    {
      id: 'editing',
      label: 'ribbon.group.editing',
      priority: 1,
      icon: 'search',
      items: [{ kind: 'button', command: 'edit.gotoLine', keyTip: 'G' }],
    },
  ],
};

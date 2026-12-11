import type { RibbonTabDef } from '../types';

// Home (A6). Items whose command is not registered are left out when the ribbon is drawn.
export const homeTab: RibbonTabDef = {
  id: 'home',
  label: 'ribbon.tab.home',
  keyTip: 'H',
  groups: [
    {
      id: 'clipboard',
      label: 'ribbon.group.clipboard',
      priority: 3,
      icon: 'clipboard-type',
      items: [
        { kind: 'split', command: 'edit.paste', menu: ['edit.paste', 'edit.pastePlain'], size: 'large', keyTip: 'V' },
        { kind: 'button', command: 'edit.cut', keyTip: 'X' },
        { kind: 'button', command: 'edit.copy', keyTip: 'C' },
        { kind: 'button', command: 'edit.copyRich', keyTip: 'Z' },
        { kind: 'button', command: 'edit.copyHtml', keyTip: 'H' },
      ],
    },
    {
      id: 'text',
      label: 'ribbon.group.text',
      priority: 5,
      icon: 'bold',
      items: [
        { kind: 'button', command: 'format.bold', keyTip: 'B' },
        { kind: 'button', command: 'format.italic', keyTip: 'I' },
        { kind: 'button', command: 'format.strikethrough', keyTip: 'S' },
        { kind: 'button', command: 'format.code', keyTip: '5' },
        { kind: 'button', command: 'format.highlight', keyTip: '6' },
        { kind: 'button', command: 'format.superscript', keyTip: 'E' },
        { kind: 'button', command: 'format.subscript', keyTip: 'U' },
        { kind: 'button', command: 'format.clear', keyTip: 'Q' },
      ],
    },
    {
      id: 'paragraph',
      label: 'ribbon.group.paragraph',
      priority: 4,
      icon: 'pilcrow',
      items: [
        {
          kind: 'dropdown',
          label: 'ribbon.style',
          icon: 'pilcrow',
          keyTip: 'Y',
          items: ['format.heading0', 'format.heading1', 'format.heading2', 'format.heading3', 'format.heading4', 'format.heading5', 'format.heading6'],
        },
        { kind: 'button', command: 'format.bulletList', keyTip: 'L' },
        { kind: 'button', command: 'format.orderedList', keyTip: 'O' },
        { kind: 'button', command: 'format.taskList', keyTip: 'K' },
        { kind: 'button', command: 'format.outdent', keyTip: '7' },
        { kind: 'button', command: 'format.indent', keyTip: '8' },
        { kind: 'button', command: 'format.blockquote', keyTip: 'W' },
        {
          kind: 'dropdown',
          label: 'ribbon.callout',
          icon: 'sticky-note',
          keyTip: 'N',
          items: ['format.calloutNote', 'format.calloutTip', 'format.calloutImportant', 'format.calloutWarning', 'format.calloutCaution'],
        },
      ],
    },
    { id: 'styles', label: 'ribbon.group.styles', priority: 2, icon: 'heading', items: [{ kind: 'gallery', source: 'styles', keyTip: 'FY' }] },
    {
      id: 'editing',
      label: 'ribbon.group.editing',
      priority: 1,
      icon: 'search',
      items: [
        { kind: 'button', command: 'edit.find', keyTip: 'FD' },
        { kind: 'button', command: 'edit.replace', keyTip: 'R' },
        { kind: 'button', command: 'edit.gotoLine', keyTip: 'G' },
        { kind: 'button', command: 'edit.selectAll', keyTip: 'A' },
        { kind: 'button', command: 'edit.selectNext', keyTip: 'D' },
      ],
    },
  ],
};

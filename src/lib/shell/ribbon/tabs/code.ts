import type { RibbonTabDef } from '../types';

// The Code tab appears while the caret is inside a fenced code block.
export const codeTab: RibbonTabDef = {
  id: 'code',
  label: 'ribbon.tab.code',
  keyTip: 'JC',
  contextual: (ctx) => ctx.kinds.has('code'),
  groups: [
    {
      id: 'codeTools',
      label: 'ribbon.group.codeBlock',
      priority: 1,
      icon: 'square-code',
      items: [
        { kind: 'button', command: 'code.language', size: 'large', keyTip: 'L' },
        { kind: 'button', command: 'code.copy', size: 'large', keyTip: 'C' },
        { kind: 'button', command: 'code.wrap', size: 'large', keyTip: 'W' },
        { kind: 'button', command: 'code.formatJson', size: 'large', keyTip: 'J' },
      ],
    },
  ],
};

import type { RibbonTabDef } from '../types';

// Help (A6).
export const helpTab: RibbonTabDef = {
  id: 'help',
  label: 'ribbon.tab.help',
  keyTip: 'Y',
  groups: [
    {
      id: 'learn',
      label: 'ribbon.group.learn',
      priority: 2,
      icon: 'book-open-text',
      items: [
        { kind: 'button', command: 'help.markdownGuide', size: 'large', keyTip: 'G' },
        { kind: 'button', command: 'help.shortcuts', size: 'large', keyTip: 'K' },
        { kind: 'button', command: 'help.whatsNew', size: 'large', keyTip: 'N' },
      ],
    },
    {
      id: 'app',
      label: 'ribbon.group.app',
      priority: 1,
      icon: 'info',
      items: [
        { kind: 'button', command: 'help.checkUpdates', keyTip: 'U' },
        { kind: 'button', command: 'help.reportIssue', keyTip: 'R' },
        { kind: 'button', command: 'help.about', keyTip: 'A' },
      ],
    },
  ],
};

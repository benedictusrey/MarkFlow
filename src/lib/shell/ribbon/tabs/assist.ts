import type { RibbonTabDef } from '../types';

// Assist (A6). Every action opens the setup card until a provider exists; the Provider group holds Never send to AI.
export const assistTab: RibbonTabDef = {
  id: 'assist',
  label: 'ribbon.tab.assist',
  keyTip: 'A',
  groups: [
    {
      id: 'rewrite',
      label: 'ribbon.group.rewrite',
      priority: 4,
      icon: 'sparkles',
      items: [
        { kind: 'button', command: 'assist.improve', size: 'large', keyTip: 'I' },
        { kind: 'button', command: 'assist.shorten', keyTip: 'S' },
        { kind: 'button', command: 'assist.expand', keyTip: 'X' },
        { kind: 'button', command: 'assist.fixGrammar', keyTip: 'G' },
      ],
    },
    {
      id: 'tone',
      label: 'ribbon.group.tone',
      priority: 3,
      icon: 'briefcase',
      items: [
        { kind: 'button', command: 'assist.toneFormal', keyTip: 'TF' },
        { kind: 'button', command: 'assist.toneFriendly', keyTip: 'TR' },
        { kind: 'button', command: 'assist.toneConcise', keyTip: 'TC' },
        { kind: 'button', command: 'assist.toneConfident', keyTip: 'TN' },
      ],
    },
    {
      id: 'write',
      label: 'ribbon.group.write',
      priority: 2,
      icon: 'pen-line',
      items: [
        { kind: 'button', command: 'assist.continue', keyTip: 'C' },
        { kind: 'button', command: 'assist.summarise', keyTip: 'U' },
        { kind: 'button', command: 'assist.outline', keyTip: 'O' },
        { kind: 'button', command: 'assist.titles', keyTip: 'H' },
        {
          kind: 'dropdown',
          label: 'ribbon.translate',
          icon: 'languages',
          keyTip: 'L',
          items: ['assist.translateEn', 'assist.translateEs', 'assist.translateFr', 'assist.translateDe', 'assist.translateIt', 'assist.translatePt', 'assist.translateJa', 'assist.translateZh'],
        },
        { kind: 'button', command: 'assist.ask', keyTip: 'Q' },
      ],
    },
    {
      id: 'provider',
      label: 'ribbon.group.provider',
      priority: 1,
      icon: 'settings',
      items: [
        { kind: 'button', command: 'assist.profile', keyTip: 'P' },
        { kind: 'button', command: 'assist.manageProviders', keyTip: 'M' },
        { kind: 'button', command: 'assist.privacy', keyTip: 'Y' },
        { kind: 'button', command: 'assist.neverSend', keyTip: 'N' },
      ],
    },
  ],
};

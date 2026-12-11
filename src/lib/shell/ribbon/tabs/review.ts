import type { RibbonTabDef } from '../types';

// Review (A6). Intensity and Spelling work now; the rest is dimmed until the suggestion engine arrives.
export const reviewTab: RibbonTabDef = {
  id: 'review',
  label: 'ribbon.tab.review',
  keyTip: 'R',
  groups: [
    {
      id: 'proofing',
      label: 'ribbon.group.proofing',
      priority: 3,
      icon: 'spell-check',
      items: [
        { kind: 'button', command: 'review.spelling', size: 'large', keyTip: 'S' },
        { kind: 'button', command: 'review.language', keyTip: 'L' },
        { kind: 'button', command: 'review.addToDictionary', keyTip: 'D' },
      ],
    },
    {
      id: 'suggestions',
      label: 'ribbon.group.suggestions',
      priority: 2,
      icon: 'lightbulb',
      items: [
        { kind: 'button', command: 'review.pane', size: 'large', keyTip: 'P' },
        { kind: 'button', command: 'review.intensityOff', keyTip: 'IO' },
        { kind: 'button', command: 'review.intensityQuiet', keyTip: 'IQ' },
        { kind: 'button', command: 'review.intensityHelpful', keyTip: 'IH' },
        { kind: 'button', command: 'review.next', keyTip: 'N' },
        { kind: 'button', command: 'review.previous', keyTip: 'V' },
        { kind: 'button', command: 'review.fixAll', keyTip: 'F' },
      ],
    },
    {
      id: 'insights',
      label: 'ribbon.group.insights',
      priority: 1,
      icon: 'bar-chart',
      items: [
        { kind: 'button', command: 'review.wordCount', keyTip: 'W' },
        { kind: 'button', command: 'review.readability', keyTip: 'RD' },
        { kind: 'button', command: 'review.outlineCheck', keyTip: 'O' },
        { kind: 'button', command: 'review.linkChecker', keyTip: 'KC' },
        { kind: 'button', command: 'review.compareSaved', keyTip: 'CS' },
        { kind: 'button', command: 'review.compareSnapshot', keyTip: 'CN' },
      ],
    },
  ],
};

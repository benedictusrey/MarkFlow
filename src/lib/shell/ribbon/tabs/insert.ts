import type { RibbonTabDef } from '../types';

// Insert (A6).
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
      items: [
        { kind: 'button', command: 'insert.link', size: 'large', keyTip: 'K' },
        { kind: 'button', command: 'insert.linkToHeading', keyTip: 'LH' },
        { kind: 'button', command: 'insert.footnote', keyTip: 'FN' },
        { kind: 'button', command: 'insert.bookmark', keyTip: 'BM' },
      ],
    },
    {
      id: 'media',
      label: 'ribbon.group.media',
      priority: 5,
      icon: 'image',
      items: [
        { kind: 'button', command: 'insert.imageFile', size: 'large', keyTip: 'IF' },
        { kind: 'button', command: 'insert.imageUrl', keyTip: 'IU' },
        { kind: 'button', command: 'insert.pasteImage', keyTip: 'IP' },
      ],
    },
    {
      id: 'tables',
      label: 'ribbon.group.tables',
      priority: 4,
      icon: 'table',
      items: [
        { kind: 'button', command: 'insert.table', size: 'large', keyTip: 'TB' },
        { kind: 'button', command: 'insert.tableFromClipboard', keyTip: 'TC' },
      ],
    },
    {
      id: 'blocks',
      label: 'ribbon.group.blocks',
      priority: 6,
      icon: 'square-code',
      items: [
        { kind: 'button', command: 'insert.codeBlock', keyTip: 'CB' },
        { kind: 'button', command: 'insert.mathInline', keyTip: 'MI' },
        { kind: 'button', command: 'insert.mathBlock', keyTip: 'MB' },
        { kind: 'button', command: 'insert.horizontalRule', keyTip: 'R' },
        { kind: 'button', command: 'insert.details', keyTip: 'DT' },
        { kind: 'button', command: 'insert.comment', keyTip: 'CM' },
        { kind: 'button', command: 'insert.frontMatter', keyTip: 'FM' },
        { kind: 'button', command: 'insert.toc', keyTip: 'TO' },
      ],
    },
    {
      id: 'diagrams',
      label: 'ribbon.group.diagrams',
      priority: 2,
      icon: 'workflow',
      items: [
        { kind: 'button', command: 'insert.mermaidFlowchart', keyTip: 'DF' },
        { kind: 'button', command: 'insert.mermaidSequence', keyTip: 'DS' },
        { kind: 'button', command: 'insert.mermaidGantt', keyTip: 'DG' },
        { kind: 'button', command: 'insert.mermaidClass', keyTip: 'DC' },
      ],
    },
    {
      id: 'symbols',
      label: 'ribbon.group.symbols',
      priority: 1,
      icon: 'omega',
      items: [
        { kind: 'button', command: 'insert.dateIso', keyTip: 'YD' },
        { kind: 'button', command: 'insert.dateLong', keyTip: 'YL' },
        { kind: 'button', command: 'insert.time', keyTip: 'YT' },
        { kind: 'button', command: 'insert.symbol', keyTip: 'SY' },
        { kind: 'button', command: 'insert.emoji', keyTip: 'EM' },
        { kind: 'button', command: 'insert.quickParts', keyTip: 'QP' },
      ],
    },
  ],
};

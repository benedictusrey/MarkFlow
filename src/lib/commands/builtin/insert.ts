import { activeEditor, editorEditable, runEditorCommand } from '../../editor/active';
import { headingsOf } from '../../editor/headings';
import {
  insertAtCaret,
  insertBookmark,
  insertComment,
  insertDetails,
  insertFootnote,
  insertFrontMatter,
  insertMathBlock,
  insertMathInline,
  insertMermaid,
  insertToc,
  MERMAID_TEMPLATES,
} from '../../editor/inserts';
import { insertCodeBlock, insertHorizontalRule, insertLink } from '../../editor/mdCommands';
import { insertTable } from '../../editor/tables';
import { buildToc } from '../../editor/toc';
import { pasteClipboardImage, insertImageFiles } from '../../editor/paste';
import { checkImageUrl, insertImageUrl } from '../../editor/imageOps';
import { t } from '../../i18n/t';
import { dialogOpen } from '../../ipc/api';
import { openInputBar, openPopup } from '../../state/ui.svelte';
import { documents } from '../../state/documents.svelte';
import type { Command } from '../registry';
import { notify, onEditor, registerAll } from './util';

const DEFAULT_SIZE = 3;

function size(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** A command that opens a panel next to its button; the panel does the inserting. */
const panel = (id: string, title: string, icon: string, kind: Parameters<typeof openPopup>[0]): Command => ({
  id,
  title,
  icon,
  enabled: editorEditable,
  run: () => openPopup(kind),
});

const MERMAID: Array<[keyof typeof MERMAID_TEMPLATES, string, string]> = [
  ['flowchart', 'Flowchart', 'workflow'],
  ['sequence', 'Sequence', 'arrow-right-left'],
  ['gantt', 'Gantt', 'chart-gantt'],
  ['class', 'Class', 'boxes'],
];

export function insertCommands(): Command[] {
  return [
    { id: 'insert.link', title: t('insert.link'), icon: 'link', keys: ['Mod-k'], enabled: editorEditable, run: () => void runEditorCommand(insertLink) },
    panel('insert.linkToHeading', t('insert.linkToHeading'), 'list-tree', 'headings'),
    onEditor('insert.footnote', t('insert.footnote'), 'asterisk', insertFootnote, ['Mod-Alt-f']),
    onEditor('insert.bookmark', t('insert.bookmark'), 'bookmark', insertBookmark),
    {
      id: 'insert.imageFile',
      title: t('insert.imageFile'),
      icon: 'image',
      enabled: editorEditable,
      // The picked file is copied into assets/ beside the document; an untitled document is asked to be saved first.
      run: async () => {
        const ed = activeEditor();
        if (!ed) return;
        if (documents.active.path === null) {
          documents.bar = { tone: 'warning', message: t('image.saveFirst'), docId: documents.active.id };
          return;
        }
        const paths = await dialogOpen('image', true);
        if (paths.length) await insertImageFiles(ed.view, paths);
        ed.focus();
      },
    },
    {
      id: 'insert.imageUrl',
      title: t('insert.imageUrl'),
      icon: 'image-down',
      enabled: editorEditable,
      run: () =>
        openInputBar({
          kind: 'imageUrl',
          title: t('insert.imageUrl'),
          submitLabel: t('insert.insert'),
          fields: [{ id: 'url', label: t('insert.imageAddress'), value: '', placeholder: 'https://' }],
          validate: (v) => (checkImageUrl(v.url ?? '') ? null : t('insert.imageUrlInvalid')),
          submit: (v) => {
            const url = checkImageUrl(v.url ?? '');
            if (url) void runEditorCommand(insertImageUrl(url));
          },
        }),
    },
    {
      id: 'insert.pasteImage',
      title: t('insert.pasteImage'),
      icon: 'clipboard-plus',
      enabled: editorEditable,
      run: async () => {
        const ed = activeEditor();
        if (ed) await pasteClipboardImage(ed.view);
        ed?.focus();
      },
    },
    {
      id: 'insert.table',
      title: t('insert.table'),
      icon: 'table',
      enabled: editorEditable,
      // With a size (`rows` counts the header row, so the picker's "3 × 4" is 3 columns and 4 rows: a header and
      // three body rows) it inserts; without one it opens the grid picker.
      run: (_ctx, arg) => {
        if (arg === undefined) {
          openPopup('table');
          return;
        }
        const a = arg as { rows?: unknown; cols?: unknown };
        void runEditorCommand(insertTable(size(a.rows, DEFAULT_SIZE), size(a.cols, DEFAULT_SIZE)));
      },
    },
    {
      id: 'insert.codeBlock',
      title: t('insert.codeBlock'),
      icon: 'square-code',
      enabled: editorEditable,
      // With a language name (or `{ language }`, or '' for none) it inserts; without one it opens the language picker.
      run: (_ctx, arg) => {
        const lang = typeof arg === 'string' ? arg : (arg as { language?: unknown } | undefined)?.language;
        if (typeof lang !== 'string') {
          openPopup('codeLanguage');
          return;
        }
        void runEditorCommand(insertCodeBlock(lang.replace(/[^\w+#.-]/g, '')));
      },
    },
    onEditor('insert.mathInline', t('insert.mathInline'), 'sigma', insertMathInline),
    onEditor('insert.mathBlock', t('insert.mathBlock'), 'square-sigma', insertMathBlock),
    ...MERMAID.map(([kind, label, icon]) => onEditor(`insert.mermaid${label}`, t(`insert.mermaid.${kind}`), icon, insertMermaid(kind))),
    {
      id: 'insert.horizontalRule',
      title: t('insert.horizontalRule'),
      icon: 'minus',
      enabled: editorEditable,
      run: () => void runEditorCommand(insertHorizontalRule),
    },
    onEditor('insert.details', t('insert.details'), 'chevrons-down-up', insertDetails),
    onEditor('insert.comment', t('insert.comment'), 'message-square-code', insertComment),
    onEditor('insert.frontMatter', t('insert.frontMatter'), 'file-pen', insertFrontMatter),
    {
      id: 'insert.toc',
      title: t('insert.toc'),
      icon: 'list-tree',
      enabled: editorEditable,
      // A marker block with a nested list of links; it is kept current when the document is saved.
      run: async () => {
        const ed = activeEditor();
        if (!ed) return;
        try {
          const list = buildToc(await headingsOf(ed.getText()));
          runEditorCommand(insertToc(list));
        } catch {
          notify(t('insert.tocFailed'), 'error');
        }
      },
    },
    { id: 'insert.dateIso', title: t('insert.dateIso'), icon: 'calendar', enabled: editorEditable, run: () => void runEditorCommand(insertAtCaret(isoDate(new Date()))) },
    {
      id: 'insert.dateLong',
      title: t('insert.dateLong'),
      icon: 'calendar-days',
      enabled: editorEditable,
      run: () => void runEditorCommand(insertAtCaret(new Date().toLocaleDateString(undefined, { dateStyle: 'long' }))),
    },
    {
      id: 'insert.time',
      title: t('insert.time'),
      icon: 'clock',
      enabled: editorEditable,
      run: () => void runEditorCommand(insertAtCaret(new Date().toLocaleTimeString(undefined, { timeStyle: 'short' }))),
    },
    panel('insert.symbol', t('insert.symbol'), 'omega', 'symbols'),
    panel('insert.emoji', t('insert.emoji'), 'smile', 'emoji'),
    panel('insert.quickParts', t('insert.quickParts'), 'blocks', 'quickParts'),
  ];
}

/** Register every Insert command; returns a function that removes them again. */
export const registerInsertCommands = (): (() => void) => registerAll(insertCommands());

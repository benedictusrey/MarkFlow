import { t } from '../../i18n/t';
import { editorEditable, runEditorCommand } from '../../editor/active';
import { insertCodeBlock, insertHorizontalRule, insertLink } from '../../editor/mdCommands';
import { insertTable } from '../../editor/tables';
import { register, type Command } from '../registry';

const DEFAULT_SIZE = 3;

function size(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}

export function insertCommands(): Command[] {
  return [
    { id: 'insert.link', title: t('insert.link'), icon: 'link', keys: ['Mod-k'], enabled: editorEditable, run: () => void runEditorCommand(insertLink) },
    {
      id: 'insert.table',
      title: t('insert.table'),
      icon: 'table',
      enabled: editorEditable,
      // `rows` counts the header row. The ribbon's grid picker passes the size it was clicked at.
      run: (_ctx, arg) => {
        const a = (arg ?? {}) as { rows?: unknown; cols?: unknown };
        void runEditorCommand(insertTable(size(a.rows, DEFAULT_SIZE), size(a.cols, DEFAULT_SIZE)));
      },
    },
    {
      id: 'insert.horizontalRule',
      title: t('insert.horizontalRule'),
      icon: 'minus',
      enabled: editorEditable,
      run: () => void runEditorCommand(insertHorizontalRule),
    },
    {
      id: 'insert.codeBlock',
      title: t('insert.codeBlock'),
      icon: 'square-code',
      enabled: editorEditable,
      // The argument is a language name, or `{ language }`.
      run: (_ctx, arg) => {
        const lang = typeof arg === 'string' ? arg : (arg as { language?: unknown } | undefined)?.language;
        void runEditorCommand(insertCodeBlock(typeof lang === 'string' ? lang.replace(/[^\w+#.-]/g, '') : ''));
      },
    },
  ];
}

/** Register every Insert command; returns a function that removes them again. */
export function registerInsertCommands(): () => void {
  const offs = insertCommands().map(register);
  return () => offs.forEach((off) => off());
}

import { t } from '../../i18n/t';
import { editorEditable, runEditorCommand } from '../../editor/active';
import {
  clearFormatting,
  indentList,
  outdentList,
  setHeading,
  toggleBlockquote,
  toggleInline,
  toggleList,
} from '../../editor/mdCommands';
import { formatTable } from '../../editor/tables';
import { register, type Command } from '../registry';
import type { StateCommand } from '@codemirror/state';

/** A command that runs a StateCommand on the active editor. */
function onEditor(id: string, title: string, icon: string, cmd: StateCommand, keys?: string[]): Command {
  return { id, title, icon, keys, enabled: editorEditable, run: () => void runEditorCommand(cmd) };
}

export function formatCommands(): Command[] {
  const headings: Command[] = ([0, 1, 2, 3, 4, 5, 6] as const).map((level) =>
    onEditor(
      `format.heading${level}`,
      level === 0 ? t('format.paragraph') : t('format.heading', { level }),
      level === 0 ? 'pilcrow' : `heading-${level}`,
      setHeading(level),
      [`Mod-${level}`],
    ),
  );
  return [
    onEditor('format.bold', t('format.bold'), 'bold', toggleInline('**'), ['Mod-b']),
    onEditor('format.italic', t('format.italic'), 'italic', toggleInline('*'), ['Mod-i']),
    onEditor('format.strikethrough', t('format.strikethrough'), 'strikethrough', toggleInline('~~'), ['Mod-Shift-x']),
    onEditor('format.code', t('format.code'), 'code', toggleInline('`'), ['Mod-`']),
    onEditor('format.highlight', t('format.highlight'), 'highlighter', toggleInline('=='), ['Mod-Shift-h']),
    onEditor('format.clear', t('format.clear'), 'remove-formatting', clearFormatting, ['Mod-Space']),
    ...headings,
    onEditor('format.bulletList', t('format.bulletList'), 'list', toggleList('bullet'), ['Mod-Shift-8']),
    onEditor('format.orderedList', t('format.orderedList'), 'list-ordered', toggleList('ordered'), ['Mod-Shift-7']),
    onEditor('format.taskList', t('format.taskList'), 'list-checks', toggleList('task'), ['Mod-Shift-9']),
    // Tab and Shift-Tab do this inside lists, from the editor's own key map.
    onEditor('format.indent', t('format.indent'), 'indent-increase', indentList),
    onEditor('format.outdent', t('format.outdent'), 'indent-decrease', outdentList),
    onEditor('format.blockquote', t('format.blockquote'), 'quote', toggleBlockquote, ['Mod-Shift-.']),
    onEditor('format.formatTable', t('format.formatTable'), 'table-properties', formatTable),
  ];
}

/** Register every Format command; returns a function that removes them again. */
export function registerFormatCommands(): () => void {
  const offs = formatCommands().map(register);
  return () => offs.forEach((off) => off());
}

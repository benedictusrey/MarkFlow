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
import { documents } from '../../state/documents.svelte';
import { settings, update } from '../../state/settings.svelte';
import { insertCallout, type CalloutKind } from '../../editor/inserts';
import { register, type Command } from '../registry';
import type { StateCommand } from '@codemirror/state';

/** A command that runs a StateCommand on the active editor. */
function onEditor(id: string, title: string, icon: string, cmd: StateCommand, keys?: string[]): Command {
  return { id, title, icon, keys, enabled: editorEditable, run: () => void runEditorCommand(cmd) };
}

const CALLOUTS: Array<[CalloutKind, string]> = [
  ['note', 'sticky-note'],
  ['tip', 'lightbulb'],
  ['important', 'message-square-warning'],
  ['warning', 'triangle-alert'],
  ['caution', 'octagon-alert'],
];

/** Syntax that GitHub does not render (A11): the first use per user shows a calm hint, once. */
function nonPortable(id: string, title: string, icon: string, cmd: StateCommand, keys?: string[]): Command {
  return {
    id,
    title,
    icon,
    keys,
    enabled: editorEditable,
    run: async () => {
      runEditorCommand(cmd);
      // Never over a bar that matters more (a failed save, a conflict); the hint waits for the next use.
      if (settings.ui.hintsSeen.includes('nonPortable') || documents.bar) return;
      documents.bar = { tone: 'info', message: t('hint.nonPortable') };
      try {
        await update({ ui: { hintsSeen: [...settings.ui.hintsSeen, 'nonPortable'] } });
      } catch {
        // The hint may appear again next time; nothing else depends on it.
      }
    },
  };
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
    nonPortable('format.highlight', t('format.highlight'), 'highlighter', toggleInline('=='), ['Mod-Shift-h']),
    nonPortable('format.superscript', t('format.superscript'), 'superscript', toggleInline('^')),
    nonPortable('format.subscript', t('format.subscript'), 'subscript', toggleInline('~')),
    onEditor('format.clear', t('format.clear'), 'remove-formatting', clearFormatting, ['Mod-Space']),
    ...headings,
    onEditor('format.bulletList', t('format.bulletList'), 'list', toggleList('bullet'), ['Mod-Shift-8']),
    onEditor('format.orderedList', t('format.orderedList'), 'list-ordered', toggleList('ordered'), ['Mod-Shift-7']),
    onEditor('format.taskList', t('format.taskList'), 'list-checks', toggleList('task'), ['Mod-Shift-9']),
    // Tab and Shift-Tab do this inside lists, from the editor's own key map.
    onEditor('format.indent', t('format.indent'), 'indent-increase', indentList),
    onEditor('format.outdent', t('format.outdent'), 'indent-decrease', outdentList),
    onEditor('format.blockquote', t('format.blockquote'), 'quote', toggleBlockquote, ['Mod-Shift-.']),
    ...CALLOUTS.map(([kind, icon]) => onEditor(`format.callout${kind[0]!.toUpperCase()}${kind.slice(1)}`, t(`format.callout.${kind}`), icon, insertCallout(kind))),
    onEditor('format.formatTable', t('format.formatTable'), 'table-properties', formatTable),
  ];
}

/** Register every Format command; returns a function that removes them again. */
export function registerFormatCommands(): () => void {
  const offs = formatCommands().map(register);
  return () => offs.forEach((off) => off());
}

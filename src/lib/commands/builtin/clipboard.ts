// Home > Clipboard. Text and HTML go through the clipboard plugin (reading it from script would ask the webview for
// permission, and the webview never answers). The shortcuts themselves are the editor's own paste, cut and copy
// events; these commands are for the ribbon buttons and the palette.
import { readText, writeHtml, writeText } from '@tauri-apps/plugin-clipboard-manager';
import { activeEditor, editorEditable, editorShown, runEditorCommand } from '../../editor/active';
import { parseDelimited } from '../../editor/csv';
import { cancelPlainPaste, handlePaste, insertPlainText } from '../../editor/paste';
import { insertTableRows } from '../../editor/tables';
import { t } from '../../i18n/t';
import { renderMarkdown } from '../../ipc/api';
import type { Command } from '../registry';
import { inOtherTextField, notify, registerAll } from './util';

const free = () => editorEditable() && !inOtherTextField();
const shown = () => editorShown() && !inOtherTextField();

async function clipboardText(): Promise<string> {
  try {
    return (await readText()) ?? '';
  } catch {
    // Nothing on the clipboard, or it holds no text.
    return '';
  }
}

/** The selected text (ranges joined by line breaks); '' when nothing is selected. */
function selectedText(): string {
  const view = activeEditor()?.view;
  return view ? view.state.selection.ranges.filter((r) => !r.empty).map((r) => view.state.sliceDoc(r.from, r.to)).join('\n') : '';
}

export async function pasteText(): Promise<void> {
  const ed = activeEditor();
  if (!ed) return;
  const text = await clipboardText();
  if (!text) return;
  cancelPlainPaste();
  const clip = { getData: (type: string) => (type === 'text/plain' ? text : ''), files: [] as File[] };
  if (!handlePaste(ed.view, new Event('paste', { cancelable: true }), clip)) insertPlainText(ed.view, text);
  ed.focus();
}

export function clipboardCommands(): Command[] {
  return [
    { id: 'edit.paste', title: t('edit.paste'), icon: 'clipboard-paste', shortcutHint: ['Mod-v'], enabled: free, run: () => pasteText() },
    {
      id: 'edit.cut',
      title: t('edit.cut'),
      icon: 'scissors',
      shortcutHint: ['Mod-x'],
      enabled: free,
      run: async () => {
        const ed = activeEditor();
        const text = selectedText();
        if (!ed || !text) return;
        await writeText(text);
        ed.view.dispatch(ed.view.state.replaceSelection(''), { userEvent: 'delete.cut', scrollIntoView: true });
        ed.focus();
      },
    },
    {
      id: 'edit.copy',
      title: t('edit.copy'),
      icon: 'copy',
      shortcutHint: ['Mod-c'],
      enabled: shown,
      run: async () => {
        const text = selectedText();
        if (text) await writeText(text);
        activeEditor()?.focus();
      },
    },
    {
      id: 'edit.copyRich',
      title: t('edit.copyRich'),
      icon: 'clipboard-type',
      enabled: shown,
      // Formatted, for pasting into a word processor or a mail: the export's HTML (math as MathML, diagrams as SVG),
      // with the words as plain text for programs that take no HTML. The selection, or the whole document.
      run: async () => {
        const ed = activeEditor();
        if (!ed) return;
        try {
          const { buildExportBody } = await import('../../export/build');
          const body = await buildExportBody(selectedText() || ed.getText(), 'clipboard');
          await writeHtml(body.html, body.plain);
          notify(t('clipboard.richCopied'));
        } catch {
          notify(t('clipboard.richFailed'), 'error');
        }
        ed.focus();
      },
    },
    {
      id: 'edit.copyHtml',
      title: t('edit.copyHtml'),
      icon: 'file-code',
      enabled: shown,
      // The HTML source, as text, of the selection or of the whole document.
      run: async () => {
        const ed = activeEditor();
        if (!ed) return;
        try {
          const out = await renderMarkdown(selectedText() || ed.getText(), { sourcepos: false });
          await writeText(out.html);
          notify(t('clipboard.htmlCopied'));
        } catch {
          notify(t('clipboard.htmlFailed'), 'error');
        }
        ed.focus();
      },
    },
    {
      id: 'insert.tableFromClipboard',
      title: t('insert.tableFromClipboard'),
      icon: 'table-properties',
      enabled: editorEditable,
      // CSV or tab separated text: the selection when there is one, the clipboard otherwise.
      run: async () => {
        const selected = selectedText();
        const rows = parseDelimited(selected || (await clipboardText()));
        if (rows.length === 0) {
          notify(t('insert.noTableData'), 'warning');
          return;
        }
        void runEditorCommand(insertTableRows(rows, selected !== ''));
      },
    },
  ];
}

export const registerClipboardCommands = (): (() => void) => registerAll(clipboardCommands());

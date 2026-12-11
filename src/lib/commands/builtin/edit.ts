import { redo, selectAll, undo } from '@codemirror/commands';
import { readText } from '@tauri-apps/plugin-clipboard-manager';
import type { EditorView } from '@codemirror/view';
import { t } from '../../i18n/t';
import { activeEditor, editorEditable, editorShown, runEditorCommand } from '../../editor/active';
import { goToLine } from '../../editor/goto';
import { ui } from '../../state/ui.svelte';
import { insertPlainText } from '../../editor/paste';
import { register, type Command } from '../registry';
import { inOtherTextField } from './util';

/** Run a CodeMirror command on the active editor's view, then give the editor the focus back. */
function runView(cmd: (view: EditorView) => boolean): boolean {
  const ed = activeEditor();
  if (!ed) return false;
  const ran = cmd(ed.view);
  ed.focus();
  return ran;
}
const canStepHistory = () => editorEditable() && !inOtherTextField();

export function editCommands(): Command[] {
  return [
    { id: 'edit.undo', title: t('edit.undo'), icon: 'undo-2', keys: ['Mod-z'], enabled: canStepHistory, run: () => void runEditorCommand(undo) },
    { id: 'edit.redo', title: t('edit.redo'), icon: 'redo-2', keys: ['Mod-y', 'Mod-Shift-z'], enabled: canStepHistory, run: () => void runEditorCommand(redo) },
    {
      id: 'edit.gotoLine',
      title: t('edit.gotoLine'),
      icon: 'corner-down-right',
      keys: ['Mod-g'],
      // Moving about is fine in a locked document; there is just nothing to move in while Preview hides the editor.
      enabled: editorShown,
      // With a line number it goes there; without, it asks for one in a bar.
      run: (_ctx, arg) => {
        const ed = activeEditor();
        if (typeof arg === 'number' && ed) {
          goToLine(ed.view, arg);
          ui.gotoLine = false;
          ed.focus();
        } else {
          ui.gotoLine = true;
        }
      },
    },
    {
      id: 'edit.pastePlain',
      title: t('edit.pastePlain'),
      icon: 'clipboard-type',
      keys: ['Mod-Shift-v'],
      enabled: editorEditable,
      // The shortcut itself never gets here: the editor lets Ctrl+Shift+V through as an ordinary paste event
      // and handles it there. This is for the ribbon button and the palette, and reads through the plugin.
      run: async () => {
        const ed = activeEditor();
        if (!ed) return;
        let text = '';
        try {
          text = (await readText()) ?? '';
        } catch {
          // The clipboard cannot be read, or it holds no text: nothing to paste.
          return;
        }
        insertPlainText(ed.view, text);
        ed.focus();
      },
    },
    {
      id: 'edit.find',
      title: t('edit.find'),
      icon: 'search',
      keys: ['Mod-f'],
      enabled: editorShown,
      // The search code is fetched the first time it is wanted.
      run: async () => {
        const ed = activeEditor();
        if (!ed) return;
        await ed.enableSearch();
        (await import('@codemirror/search')).openSearchPanel(ed.view);
        // The find field takes the keys that follow, whether or not the panel was already open.
        const field = ed.view.dom.querySelector<HTMLInputElement>('input[main-field]');
        field?.focus();
        field?.select();
      },
    },
    {
      id: 'edit.replace',
      title: t('edit.replace'),
      icon: 'replace',
      keys: ['Mod-h'],
      enabled: editorEditable,
      run: async () => {
        const ed = activeEditor();
        if (!ed) return;
        await ed.enableSearch();
        (await import('@codemirror/search')).openSearchPanel(ed.view);
        ed.view.dom.querySelector<HTMLInputElement>('input[name="replace"]')?.focus();
      },
    },
    {
      id: 'edit.selectAll',
      title: t('edit.selectAll'),
      icon: 'text-select',
      keys: ['Mod-a'],
      enabled: () => editorShown() && !inOtherTextField(),
      run: () => void runView(selectAll),
    },
    {
      id: 'edit.selectNext',
      title: t('edit.selectNext'),
      icon: 'text-cursor-input',
      keys: ['Mod-d'],
      enabled: () => editorShown() && !inOtherTextField(),
      run: async () => runView((await import('@codemirror/search')).selectNextOccurrence),
    },
  ];
}

/** Register the Edit commands; returns a function that removes them again. */
export function registerEditCommands(): () => void {
  const offs = editCommands().map(register);
  return () => offs.forEach((off) => off());
}

import { redo, undo } from '@codemirror/commands';
import { t } from '../../i18n/t';
import { activeEditor, editorEditable, editorShown, runEditorCommand } from '../../editor/active';
import { goToLine } from '../../editor/goto';
import { ui } from '../../state/ui.svelte';
import { insertPlainText } from '../../editor/paste';
import { register, type Command } from '../registry';

/** A text box outside the editor has the focus (the Go to line bar): undo and redo belong to it. */
const inOtherTextField = () => document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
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
      // and handles it there (reading the clipboard from script would ask the user for permission). This is
      // for the ribbon button and the palette.
      run: async () => {
        const ed = activeEditor();
        if (!ed) return;
        let text = '';
        try {
          text = await navigator.clipboard.readText();
        } catch {
          // The clipboard cannot be read (no permission, or it holds no text): nothing to paste.
          return;
        }
        insertPlainText(ed.view, text);
        ed.focus();
      },
    },
  ];
}

/** Register the Edit commands; returns a function that removes them again. */
export function registerEditCommands(): () => void {
  const offs = editCommands().map(register);
  return () => offs.forEach((off) => off());
}

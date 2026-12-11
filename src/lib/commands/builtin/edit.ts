import { t } from '../../i18n/t';
import { activeEditor, editorEditable } from '../../editor/active';
import { insertPlainText } from '../../editor/paste';
import { register, type Command } from '../registry';

export function editCommands(): Command[] {
  return [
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

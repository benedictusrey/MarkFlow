// Small helpers the command files share.
import type { StateCommand } from '@codemirror/state';
import { editorEditable, runEditorCommand } from '../../editor/active';
import { t } from '../../i18n/t';
import { documents } from '../../state/documents.svelte';
import { register, type Command } from '../registry';

/** A text box outside the editor has the focus (the Go to line bar, the search panel): its own keys apply. */
export const inOtherTextField = (): boolean => document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;

export const NOT_YET = (): string => t('common.notAvailableYet');

/** A command that runs a StateCommand on the active editor. */
export function onEditor(id: string, title: string, icon: string, cmd: StateCommand, keys?: string[]): Command {
  return { id, title, icon, keys, enabled: editorEditable, run: () => void runEditorCommand(cmd) };
}

/** A command whose behaviour belongs to a later task: shown, dimmed, with the reason in its tooltip. */
export function later(id: string, title: string, icon: string, keys?: string[]): Command {
  return { id, title, icon, keys, enabled: () => false, disabledReason: NOT_YET(), run: () => {} };
}

/** A calm note under the tabs that goes away by itself. */
export function notify(message: string, tone: 'info' | 'warning' | 'error' = 'info'): void {
  documents.bar = { tone, message };
  const shown = documents.bar;
  setTimeout(() => {
    if (documents.bar === shown) documents.bar = null;
  }, 4000);
}

/** Register a list of commands; one function removes them all. */
export function registerAll(list: Command[]): () => void {
  const offs = list.map(register);
  return () => offs.forEach((off) => off());
}

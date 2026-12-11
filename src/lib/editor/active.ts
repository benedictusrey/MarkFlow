// The editor the format and insert commands act on. The one mounted editor registers itself here.
import type { StateCommand } from '@codemirror/state';
import { ui } from '../state/ui.svelte';
import type { EditorHandle } from './createEditor';

let current: EditorHandle | null = null;
const listeners = new Set<() => void>();

/** Called when the editor comes or goes, or its read-only state changed: things that show what can be done look again. */
export function subscribeActive(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function notifyActiveChanged(): void {
  [...listeners].forEach((cb) => cb());
}

export function setActiveEditor(handle: EditorHandle | null): void {
  current = handle;
  notifyActiveChanged();
}

export function activeEditor(): EditorHandle | null {
  return current;
}

/**
 * True when an editor is mounted and the user can edit in it: not read-only, not locked, and on screen. In
 * Preview the editor stays mounted but hidden, so nothing may reach it. Every way of editing asks this.
 */
export function editorEditable(): boolean {
  return current !== null && !current.view.state.readOnly && !ui.locked && (ui.split || ui.mode === 'markdown');
}

/** True when an editor is mounted and on screen, whether or not it can be edited (the lock allows moving about). */
export function editorShown(): boolean {
  return current !== null && (ui.split || ui.mode === 'markdown');
}

/** Run a StateCommand on the active editor, then give the editor the focus back. */
export function runEditorCommand(cmd: StateCommand): boolean {
  const ed = current;
  if (!ed || !editorEditable()) return false;
  const ran = cmd({ state: ed.view.state, dispatch: ed.view.dispatch.bind(ed.view) });
  ed.focus();
  return ran;
}

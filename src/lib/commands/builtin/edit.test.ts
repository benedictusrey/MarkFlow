import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setActiveEditor } from '../../editor/active';
import { createEditor, type EditorHandle } from '../../editor/createEditor';
import { ui } from '../../state/ui.svelte';
import { effectiveKeys } from '../keymap';
import { execute, get, getContext } from '../registry';
import { registerEditCommands } from './edit';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let off: () => void;
let host: HTMLElement;
let ed: EditorHandle;

const enabled = (id: string) => get(id)!.enabled?.(getContext()) ?? true;
const caretLine = () => ed.view.state.doc.lineAt(ed.view.state.selection.main.head).number;

beforeEach(() => {
  mockIPC(() => null);
  ui.mode = 'markdown';
  ui.split = false;
  ui.locked = false;
  ui.gotoLine = false;
  off = registerEditCommands();
  host = document.createElement('div');
  document.body.append(host);
  ed = createEditor(host, 'one\ntwo\nthree\nfour\n', { docId: 'd' });
  setActiveEditor(ed);
});
afterEach(() => {
  setActiveEditor(null);
  ed.destroy();
  host.remove();
  off();
  clearMocks();
});

describe('undo and redo', () => {
  it('are registered with the usual shortcuts', () => {
    expect(effectiveKeys('edit.undo')).toEqual(['Mod-z']);
    expect(effectiveKeys('edit.redo')).toEqual(['Mod-y', 'Mod-Shift-z']);
  });

  it('step back and forward through the editor history', async () => {
    ed.view.dispatch({ changes: { from: 0, insert: 'X' }, userEvent: 'input.type' });
    expect(ed.getText().startsWith('Xone')).toBe(true);
    expect(await execute('edit.undo')).toBe(true);
    expect(ed.getText().startsWith('one')).toBe(true);
    expect(await execute('edit.redo')).toBe(true);
    expect(ed.getText().startsWith('Xone')).toBe(true);
  });

  it('are disabled where nothing can be edited', () => {
    expect(enabled('edit.undo')).toBe(true);
    ui.mode = 'preview';
    expect(enabled('edit.undo')).toBe(false);
    expect(enabled('edit.redo')).toBe(false);
    ui.mode = 'markdown';
    ui.locked = true;
    expect(enabled('edit.undo')).toBe(false);
  });
});

describe('go to line', () => {
  it('is registered on Ctrl+G and open whenever the editor is shown, locked or not', () => {
    expect(effectiveKeys('edit.gotoLine')).toEqual(['Mod-g']);
    expect(enabled('edit.gotoLine')).toBe(true);
    ui.locked = true;
    expect(enabled('edit.gotoLine')).toBe(true);
    ui.split = true;
    ui.mode = 'preview';
    expect(enabled('edit.gotoLine')).toBe(true);
    ui.split = false;
    expect(enabled('edit.gotoLine')).toBe(false);
  });

  it('opens the bar when run without a line', async () => {
    await execute('edit.gotoLine');
    expect(ui.gotoLine).toBe(true);
  });

  it('moves the caret to a line, clamping to the document', async () => {
    await execute('edit.gotoLine', 3);
    expect(caretLine()).toBe(3);
    expect(ed.view.state.selection.main.head).toBe(ed.view.state.doc.line(3).from);
    await execute('edit.gotoLine', 999);
    expect(caretLine()).toBe(ed.view.state.doc.lines);
    await execute('edit.gotoLine', 0);
    expect(caretLine()).toBe(1);
    expect(ui.gotoLine).toBe(false);
  });
});

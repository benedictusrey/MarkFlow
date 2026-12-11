import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setActiveEditor } from '../../editor/active';
import { createEditor, type EditorHandle } from '../../editor/createEditor';
import { ui } from '../../state/ui.svelte';
import { effectiveKeys } from '../keymap';
import { all, execute, get } from '../registry';
import { registerFormatCommands } from './format';
import { registerViewCommands } from './view';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let offs: Array<() => void>;
let host: HTMLElement;
let ed: EditorHandle | undefined;

beforeEach(() => {
  mockIPC(() => null);
  ui.mode = 'markdown';
  ui.split = false;
  ui.locked = false;
  offs = [registerViewCommands(), registerFormatCommands()];
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  setActiveEditor(null);
  ed?.destroy();
  ed = undefined;
  host.remove();
  offs.forEach((off) => off());
  clearMocks();
});

describe('view commands', () => {
  it('registers the mode, split and lock commands with their shortcuts', () => {
    expect(effectiveKeys('view.toggleMode')).toEqual(['Mod-e']);
    expect(effectiveKeys('view.split')).toEqual(['Mod-\\']);
    expect(effectiveKeys('view.lock')).toEqual([]);
    expect(all().filter((c) => c.id.startsWith('view.'))).toHaveLength(3);
  });

  it('toggles the mode and reports it as checked', async () => {
    const cmd = get('view.toggleMode')!;
    expect(cmd.checked?.({ platform: 'win' })).toBe(false);
    await execute('view.toggleMode');
    expect(ui.mode).toBe('preview');
    expect(cmd.checked?.({ platform: 'win' })).toBe(true);
    await execute('view.toggleMode');
    expect(ui.mode).toBe('markdown');
  });

  it('toggles split', async () => {
    await execute('view.split');
    expect(ui.split).toBe(true);
    expect(get('view.split')!.checked?.({ platform: 'win' })).toBe(true);
    await execute('view.split');
    expect(ui.split).toBe(false);
  });

  it('lock makes the editor read-only and disables format commands, unlock restores them', async () => {
    ed = createEditor(host, 'hello', { docId: 'd' });
    ed.view.dispatch({ selection: { anchor: 0, head: 5 } });
    setActiveEditor(ed);
    expect(await execute('format.bold')).toBe(true);
    expect(ed.getText()).toBe('**hello**');

    ed.setOptions({ readOnly: true });
    ui.locked = true;
    expect(ed.view.state.readOnly).toBe(true);
    expect(ed.view.contentDOM.getAttribute('contenteditable')).toBe('false');
    expect(await execute('format.italic')).toBe(false);
    expect(ed.getText()).toBe('**hello**');

    ed.setOptions({ readOnly: false });
    expect(ed.view.state.readOnly).toBe(false);
    expect(ed.view.contentDOM.getAttribute('contenteditable')).toBe('true');
  });

  it('the lock command flips ui.locked and reports checked', async () => {
    await execute('view.lock');
    expect(ui.locked).toBe(true);
    expect(get('view.lock')!.checked?.({ platform: 'win' })).toBe(true);
    await execute('view.lock');
    expect(ui.locked).toBe(false);
  });

  it('keeps the lock across a document switch', () => {
    ed = createEditor(host, 'a', { docId: 'a' });
    ed.setOptions({ readOnly: true });
    ed.setDocument('b', 'b text');
    expect(ed.view.state.readOnly).toBe(true);
    ed.setDocument('a', 'a');
    expect(ed.view.state.readOnly).toBe(true);
    ed.setOptions({ readOnly: false });
    ed.setDocument('b', 'b text');
    expect(ed.view.state.readOnly).toBe(false);
  });
});

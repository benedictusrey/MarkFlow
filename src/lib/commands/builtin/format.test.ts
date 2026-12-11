import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setActiveEditor } from '../../editor/active';
import { createEditor, type EditorHandle } from '../../editor/createEditor';
import { ui } from '../../state/ui.svelte';
import { all, execute, get } from '../registry';
import { effectiveKeys, findConflicts } from '../keymap';
import { registerEditCommands } from './edit';
import { registerFormatCommands } from './format';
import { registerInsertCommands } from './insert';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let offs: Array<() => void>;
let host: HTMLElement;
let ed: EditorHandle | undefined;

const mount = (doc: string, from: number, to = from) => {
  ed = createEditor(host, doc, { docId: 'd' });
  ed.view.dispatch({ selection: { anchor: from, head: to } });
  setActiveEditor(ed);
};

beforeEach(() => {
  mockIPC(() => null);
  offs = [registerFormatCommands(), registerInsertCommands(), registerEditCommands()];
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

describe('format and insert commands', () => {
  it('registers every command with the ids and shortcuts of the ribbon', () => {
    const keys: Record<string, string> = {
      'format.bold': 'Mod-b',
      'format.italic': 'Mod-i',
      'format.strikethrough': 'Mod-Shift-x',
      'format.code': 'Mod-`',
      'format.highlight': 'Mod-Shift-h',
      'format.clear': 'Mod-Space',
      'format.bulletList': 'Mod-Shift-8',
      'format.orderedList': 'Mod-Shift-7',
      'format.taskList': 'Mod-Shift-9',
      'format.blockquote': 'Mod-Shift-.',
      'insert.link': 'Mod-k',
      'edit.pastePlain': 'Mod-Shift-v',
    };
    for (let i = 0; i <= 6; i++) keys[`format.heading${i}`] = `Mod-${i}`;
    for (const [id, key] of Object.entries(keys)) expect(effectiveKeys(id), id).toEqual([key]);
    for (const id of ['format.indent', 'format.outdent', 'format.formatTable', 'insert.table', 'insert.horizontalRule', 'insert.codeBlock']) {
      expect(get(id), id).toBeDefined();
    }
    expect(findConflicts()).toEqual([]);
    expect(all().every((c) => c.title && c.title !== c.id)).toBe(true);
  });

  it('is disabled with no editor and refuses to run', async () => {
    setActiveEditor(null);
    expect(get('format.bold')!.enabled!({ platform: 'win' })).toBe(false);
    expect(await execute('format.bold')).toBe(false);
  });

  it('is disabled while the editor is read-only', async () => {
    setActiveEditor({ view: { state: { readOnly: true } } } as unknown as EditorHandle);
    expect(get('format.bold')!.enabled!({ platform: 'win' })).toBe(false);
    expect(await execute('insert.link')).toBe(false);
    setActiveEditor(null);
  });

  it('bold wraps the word and one undo restores it', async () => {
    mount('hello world', 2);
    expect(await execute('format.bold')).toBe(true);
    expect(ed!.getText()).toBe('**hello** world');
    const { undo } = await import('@codemirror/commands');
    undo(ed!.view);
    expect(ed!.getText()).toBe('hello world');
  });

  it('runs headings, lists, table and code block through execute', async () => {
    mount('title', 0);
    await execute('format.heading2');
    expect(ed!.getText()).toBe('## title');
    await execute('format.heading0');
    expect(ed!.getText()).toBe('title');
    await execute('format.bulletList');
    expect(ed!.getText()).toBe('- title');
    ed!.setText('');
    mount('', 0);
    await execute('insert.table', { rows: 2, cols: 2 });
    expect(ed!.getText().split('\n')).toHaveLength(3);
    // Without a size the command opens the grid picker instead.
    await execute('insert.table');
    expect(ui.popup?.kind).toBe('table');
    ui.popup = null;
  });
});

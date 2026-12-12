import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The clipboard is always mocked: a test must never overwrite the user's own clipboard.
const clip = vi.hoisted(() => ({ text: '', readText: vi.fn(), writeText: vi.fn(), writeHtml: vi.fn(), body: vi.fn() }));
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({
  readText: clip.readText,
  writeText: clip.writeText,
  writeHtml: clip.writeHtml,
}));
vi.mock('../../export/build', () => ({ buildExportBody: clip.body }));

import { setActiveEditor } from '../../editor/active';
import { createEditor, type EditorHandle } from '../../editor/createEditor';
import { bindKeys, displayKeys } from '../keymap';
import { get, execute } from '../registry';
import { registerClipboardCommands } from './clipboard';
import { registerEditCommands } from './edit';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let host: HTMLElement;
let ed: EditorHandle | undefined;
let offs: Array<() => void>;
const mount = (doc: string, from: number, to = from) => {
  ed = createEditor(host, doc, { docId: 'd' });
  ed.view.dispatch({ selection: { anchor: from, head: to } });
  setActiveEditor(ed);
};

beforeEach(() => {
  clip.text = '';
  clip.readText.mockImplementation(async () => clip.text);
  clip.writeText.mockImplementation(async (t: string) => void (clip.text = t));
  mockIPC((cmd, args) => {
    if (cmd === 'render_markdown') return { html: `<p>${(args as { text: string }).text}</p>\n`, headings: [], hasMath: false, hasMermaid: false, frontMatter: null };
    return null;
  });
  offs = [registerEditCommands(), registerClipboardCommands()];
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
  vi.clearAllMocks();
});

describe('clipboard commands (text through the plugin)', () => {
  it('Paste as plain text inserts the clipboard text as it is', async () => {
    clip.text = 'a **b**\r\nc';
    mount('x', 1);
    expect(await execute('edit.pastePlain')).toBe(true);
    expect(ed!.getText()).toBe('xa **b**\nc');
  });

  it('Paste does what a paste does: a URL over a selection becomes a link', async () => {
    clip.text = 'https://x.test';
    mount('see docs now', 4, 8);
    await execute('edit.paste');
    expect(ed!.getText()).toBe('see [docs](https://x.test) now');
  });

  it('Paste puts text at the caret otherwise', async () => {
    clip.text = 'plain';
    mount('ab', 1);
    await execute('edit.paste');
    expect(ed!.getText()).toBe('aplainb');
  });

  it('copy writes the selection; cut writes it and removes it; with no selection they do nothing', async () => {
    mount('hello world', 0, 5);
    await execute('edit.copy');
    expect(clip.writeText).toHaveBeenCalledWith('hello');
    expect(ed!.getText()).toBe('hello world');
    await execute('edit.cut');
    expect(ed!.getText()).toBe(' world');
    clip.writeText.mockClear();
    ed!.view.dispatch({ selection: { anchor: 1 } });
    await execute('edit.copy');
    expect(clip.writeText).not.toHaveBeenCalled();
  });

  it('Copy as HTML writes the rendered HTML of the selection, or of the document', async () => {
    mount('# T\n\nbody', 0, 3);
    await execute('edit.copyHtml');
    expect(clip.text).toBe('<p># T</p>\n');
    ed!.view.dispatch({ selection: { anchor: 0 } });
    await execute('edit.copyHtml');
    expect(clip.text).toBe('<p># T\n\nbody</p>\n');
  });

  it('Copy as rich text writes the enhanced HTML with a plain text fallback, of the selection or of the document', async () => {
    clip.body.mockImplementation(async (md: string) => ({ html: `<p><strong>${md}</strong></p>`, plain: `${md}\n`, title: 'T', diagramCss: [] }));
    mount('**hi** there', 0, 6);
    const cmd = get('edit.copyRich')!;
    expect(cmd.enabled!({ platform: 'win' })).toBe(true);
    expect(await execute('edit.copyRich')).toBe(true);
    expect(clip.writeHtml).toHaveBeenCalledWith('<p><strong>**hi**</strong></p>', '**hi**\n');
    ed!.view.dispatch({ selection: { anchor: 0 } });
    await execute('edit.copyRich');
    expect(clip.writeHtml).toHaveBeenLastCalledWith('<p><strong>**hi** there</strong></p>', '**hi** there\n');
    expect(clip.writeText).not.toHaveBeenCalled();
  });

  it('Copy as rich text says so when the clipboard refuses', async () => {
    clip.body.mockResolvedValue({ html: '<p>x</p>', plain: 'x', title: 'x', diagramCss: [] });
    clip.writeHtml.mockRejectedValueOnce(new Error('busy'));
    mount('x', 0);
    await execute('edit.copyRich');
    const { documents } = await import('../../state/documents.svelte');
    expect(documents.bar?.tone).toBe('error');
  });

  it('a clipboard that cannot be read pastes nothing and does not throw', async () => {
    clip.readText.mockRejectedValue(new Error('denied'));
    mount('ab', 1);
    await expect(execute('edit.pastePlain')).resolves.toBe(true);
    expect(ed!.getText()).toBe('ab');
  });

  it('Table from clipboard turns CSV or tab separated text into a table', async () => {
    clip.text = 'name,note\n"Smith, J",ok';
    mount('', 0);
    expect(await execute('insert.tableFromClipboard')).toBe(true);
    expect(ed!.getText()).toBe('| name     | note |\n| -------- | ---- |\n| Smith, J | ok   |');
  });

  it('Table from CSV uses the selected text first', async () => {
    clip.text = 'ignored';
    mount('a,b\n1,2', 0, 7);
    await execute('insert.tableFromClipboard');
    expect(ed!.getText()).toBe('| a   | b   |\n| --- | --- |\n| 1   | 2   |');
  });

  it('Ctrl+V, Ctrl+X and Ctrl+C are shown as hints but never bound, so the native clipboard events run', () => {
    mount('abc', 0, 3);
    const off = bindKeys(window);
    try {
      for (const [id, key] of [['edit.cut', 'x'], ['edit.copy', 'c'], ['edit.paste', 'v']] as const) {
        expect(get(id)!.keys, id).toBeUndefined();
        expect(displayKeys(id), id).toEqual([`Mod-${key}`]);
        const e = new KeyboardEvent('keydown', { key, code: `Key${key.toUpperCase()}`, ctrlKey: true, bubbles: true, cancelable: true });
        ed!.view.contentDOM.dispatchEvent(e);
        expect(e.defaultPrevented, id).toBe(false);
      }
      expect(ed!.getText()).toBe('abc');
    } finally {
      off();
    }
  });
});

describe('native paste and copy survive the shortcuts', () => {
  const withClipboard = (type: string, data: Record<string, string>) => {
    const store = { ...data };
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', {
      value: { getData: (k: string) => store[k] ?? '', setData: (k: string, v: string) => void (store[k] = v), clearData: () => {}, files: [], items: [], types: Object.keys(store) },
    });
    return { e, store };
  };
  it('Ctrl+V is left alone, and the paste that follows turns HTML into Markdown', async () => {
    mockIPC((cmd) => (cmd === 'html_to_markdown' ? '**x**' : null));
    mount('a ', 2);
    const off = bindKeys(window);
    try {
      const key = new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true, cancelable: true });
      ed!.view.contentDOM.dispatchEvent(key);
      expect(key.defaultPrevented).toBe(false);
      const { e } = withClipboard('paste', { 'text/html': '<b>x</b>', 'text/plain': 'x' });
      ed!.view.contentDOM.dispatchEvent(e);
      await new Promise((r) => setTimeout(r, 30));
      expect(ed!.getText()).toBe('a **x**');
    } finally {
      off();
    }
  });
  it('Ctrl+C with an empty selection copies the whole line (no selection needed)', () => {
    mount('one\ntwo words\nthree', 6);
    const off = bindKeys(window);
    try {
      const key = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true });
      ed!.view.contentDOM.dispatchEvent(key);
      expect(key.defaultPrevented).toBe(false);
      // The handler wants the browser's own selection inside the editor, as it is when the editor has focus.
      ed!.view.focus();
      const line = ed!.view.contentDOM.querySelectorAll('.cm-line')[1]!.firstChild!;
      document.getSelection()!.setBaseAndExtent(line, 0, line, 0);
      (ed!.view as unknown as { observer: { readSelectionRange(): void } }).observer.readSelectionRange();
      const { e, store } = withClipboard('copy', {});
      ed!.view.contentDOM.dispatchEvent(e);
      expect(store['text/plain']).toBe('two words');
    } finally {
      off();
    }
  });
});

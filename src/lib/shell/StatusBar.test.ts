import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { registerEditCommands } from '../commands/builtin/edit';
import { registerStatusCommands } from '../commands/builtin/status';
import { setActiveEditor } from '../editor/active';
import { caret } from '../editor/caret.svelte';
import { createEditor, type EditorHandle } from '../editor/createEditor';
import { documents } from '../state/documents.svelte';
import { ui } from '../state/ui.svelte';
import StatusBar from './StatusBar.svelte';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

type Loaded = { path: string; text: string; encoding: string; bom: boolean; eol: string };
let files: Record<string, Loaded>;
let saves: Array<{ text: string; encoding: string; bom: boolean; eol: string }>;
let reopens: Array<{ path: string; encoding: string }>;
let offs: Array<() => void>;

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
    await tick();
  }
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const button = (re: RegExp) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => re.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))!;
const item = (re: RegExp) => [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((b) => re.test(b.textContent ?? ''))!;

beforeEach(() => {
  files = {
    'C:\\n\\crlf.md': { path: 'C:\\n\\crlf.md', text: 'one\ntwo\n', encoding: 'utf-8', bom: false, eol: 'crlf' },
    'C:\\n\\wide.md': { path: 'C:\\n\\wide.md', text: 'hello\n', encoding: 'utf-16le', bom: true, eol: 'lf' },
    'C:\\n\\fm.md': {
      path: 'C:\\n\\fm.md',
      text: '---\ntitle: Front matter words that do not count\n---\n# Heading\n\n' + 'word '.repeat(459) + 'end\n',
      encoding: 'utf-8',
      bom: false,
      eol: 'lf',
    },
  };
  saves = [];
  reopens = [];
  mockIPC((cmd, args) => {
    const a = args as Record<string, any>;
    if (cmd === 'doc_open') return { ...files[a.path], mixedEol: false, lossy: false, mtime: 1 };
    if (cmd === 'doc_reopen') {
      reopens.push({ path: a.path, encoding: a.encoding });
      return { ...files[a.path], encoding: a.encoding, mixedEol: false, lossy: false, mtime: 1 };
    }
    if (cmd === 'doc_save') {
      saves.push({ text: a.text, encoding: a.encoding, bom: a.bom, eol: a.eol });
      return { mtime: 2, size: 1 };
    }
    return null;
  });
  documents.reset();
  ui.statusMenu = null;
  ui.mode = 'markdown';
  ui.split = false;
  caret.line = 1;
  caret.col = 1;
  offs = [registerStatusCommands(), registerEditCommands()];
});
afterEach(() => {
  cleanup();
  setActiveEditor(null);
  offs.forEach((off) => off());
  clearMocks();
});

describe('status bar', () => {
  it('shows the defaults for a new document', async () => {
    const { container } = render(StatusBar);
    await settle();
    const text = container.textContent!;
    expect(text).toContain('Ln 1, Col 1');
    expect(text).toContain('0 words');
    expect(text).toContain('UTF-8');
    expect(text).toContain('LF');
    expect(text).toContain('GFM');
    expect(text).toContain('Saved');
    // The flavour is plain text for now, and so is the saved state.
    expect(container.querySelector('.plain')?.tagName).toBe('SPAN');
  });

  it('shows CRLF for a CRLF document, and clicking it opens the line-ending menu', async () => {
    await documents.open('C:\\n\\crlf.md');
    render(StatusBar);
    await settle();
    const eol = button(/^Line endings: CRLF/);
    expect(eol.textContent!.trim()).toBe('CRLF');
    await fireEvent.click(eol);
    await settle();
    const menu = document.querySelector('[role="menu"]')!;
    expect(menu).not.toBeNull();
    expect(item(/LF/).getAttribute('aria-checked')).toBe('false');
    expect(item(/CRLF/).getAttribute('aria-checked')).toBe('true');
  });

  it('choosing LF marks the document edited, and a save writes LF', async () => {
    const id = (await documents.open('C:\\n\\crlf.md'))!;
    const { container } = render(StatusBar);
    await settle();
    expect(container.textContent).toContain('Saved');
    await fireEvent.click(button(/^Line endings/));
    await settle();
    await fireEvent.click(document.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="false"]')!);
    await settle();
    expect(documents.isDirty(id)).toBe(true);
    expect(container.textContent).toContain('Edited');
    expect(button(/^Line endings/).textContent!.trim()).toBe('LF');
    expect(ui.statusMenu).toBeNull();
    await documents.save(id);
    expect(saves).toEqual([{ text: 'one\ntwo\n', encoding: 'utf-8', bom: false, eol: 'lf' }]);
    await settle();
    expect(container.textContent).toContain('Saved');
  });

  it('names the encoding of a UTF-16 LE document with a byte order mark, and UTF-8 with BOM', async () => {
    await documents.open('C:\\n\\wide.md');
    render(StatusBar);
    await settle();
    expect(button(/^Encoding:/).textContent!.trim()).toBe('UTF-16 LE');
    documents.setEncoding(documents.active.id, 'utf-8', true);
    await settle();
    expect(button(/^Encoding:/).textContent!.trim()).toBe('UTF-8 with BOM');
    documents.setEncoding(documents.active.id, 'windows-1252', false);
    await settle();
    expect(button(/^Encoding:/).textContent!.trim()).toBe('Windows-1252');
  });

  it('closes a menu on Escape and gives the focus back to its button, and moves through items with the arrows', async () => {
    render(StatusBar);
    await settle();
    const eol = button(/^Line endings/);
    await fireEvent.click(eol);
    await settle();
    const items = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
    expect(document.activeElement).toBe(items[0]);
    await fireEvent.keyDown(items[0]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    await fireEvent.keyDown(items[1]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[0]);
    await fireEvent.keyDown(items[0]!, { key: 'Escape' });
    await settle();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(eol);
  });

  it('offers to reopen with an encoding from the list, and refuses with a calm bar when there are unsaved changes', async () => {
    const id = (await documents.open('C:\\n\\crlf.md'))!;
    render(StatusBar);
    await settle();
    await fireEvent.click(button(/^Encoding:/));
    await settle();
    expect(item(/^Reopen with encoding/)).toBeTruthy();
    expect(item(/^Save with encoding/)).toBeTruthy();
    await fireEvent.click(item(/^Reopen with encoding/));
    await settle();
    await fireEvent.click(item(/^Windows-1252/));
    await settle();
    expect(reopens).toEqual([{ path: 'C:\\n\\crlf.md', encoding: 'windows-1252' }]);
    expect(documents.active.encoding).toBe('windows-1252');

    documents.setText(id, 'changed');
    await fireEvent.click(button(/^Encoding:/));
    await settle();
    await fireEvent.click(item(/^Reopen with encoding/));
    await settle();
    await fireEvent.click(item(/^UTF-8/));
    await settle();
    expect(reopens).toHaveLength(1);
    expect(documents.bar?.tone).toBe('info');
  });

  it('save with encoding sets what the next save writes and marks the document edited', async () => {
    const id = (await documents.open('C:\\n\\crlf.md'))!;
    render(StatusBar);
    await settle();
    await fireEvent.click(button(/^Encoding:/));
    await settle();
    await fireEvent.click(item(/^Save with encoding/));
    await settle();
    await fireEvent.click(item(/^UTF-8 with BOM/));
    await settle();
    expect(documents.active.encoding).toBe('utf-8');
    expect(documents.active.bom).toBe(true);
    expect(documents.isDirty(id)).toBe(true);
  });

  it('cannot reopen a document that was never saved', async () => {
    render(StatusBar);
    await settle();
    await fireEvent.click(button(/^Encoding:/));
    await settle();
    expect((item(/^Reopen with encoding/) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the caret position and opens Go to line, which needs the editor on screen', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const ed: EditorHandle = createEditor(host, 'a\nb\n', { docId: 'd' });
    setActiveEditor(ed);
    render(StatusBar);
    await settle();
    caret.line = 12;
    caret.col = 4;
    await settle();
    const pos = button(/^Line 12, column 4/);
    expect(pos.textContent!.trim()).toBe('Ln 12, Col 4');
    expect(pos.disabled).toBe(false);
    await fireEvent.click(pos);
    expect(ui.gotoLine).toBe(true);
    ui.gotoLine = false;
    ui.mode = 'preview';
    await settle();
    expect(button(/^Line 12/).disabled).toBe(true);
    ed.destroy();
    host.remove();
  });

  it('reports the failure of a save in coral, and clicking it brings the explanation back', async () => {
    const id = (await documents.open('C:\\n\\crlf.md'))!;
    mockIPC((cmd) => {
      if (cmd === 'doc_save') throw { kind: 'ReadOnly', message: '' };
      return null;
    });
    documents.setText(id, 'x');
    render(StatusBar);
    await settle();
    await documents.save(id);
    await settle();
    const failed = button(/^Save failed/);
    expect(failed.tagName).toBe('BUTTON');
    expect(failed.textContent).toContain('Save failed');
    documents.dismissBar();
    await fireEvent.click(failed);
    expect(documents.bar?.message).toMatch(/read-only/);
  });
});

describe('word count', () => {
  it('is counted after a pause and leaves front matter out; its popover lists words, characters and reading time', async () => {
    await documents.open('C:\\n\\fm.md');
    render(StatusBar);
    await settle();
    await wait(80);
    await settle();
    // Heading (1) + 459 words + end.
    expect(button(/^Document statistics/).textContent!.trim()).toBe('461 words');
    await fireEvent.click(button(/^Document statistics/));
    await settle();
    const dialog = document.querySelector('[role="dialog"]')!;
    const cells = [...dialog.querySelectorAll('dd')].map((d) => d.textContent);
    expect(cells[0]).toBe('461');
    // Characters of the body: "# Heading" (9) + 459 * 5 + "end" (3).
    expect(cells[1]).toBe(new Intl.NumberFormat().format(9 + 459 * 5 + 3));
    expect(cells[2]).toBe('2 min');
    await fireEvent.keyDown(dialog, { key: 'Escape' });
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('follows typing only after a pause', async () => {
    const id = (await documents.open('C:\\n\\crlf.md'))!;
    render(StatusBar);
    await settle();
    await wait(80);
    await settle();
    expect(button(/^Document statistics/).textContent!.trim()).toBe('2 words');
    documents.setText(id, 'one two three four five');
    await settle();
    expect(button(/^Document statistics/).textContent!.trim()).toBe('2 words');
    await wait(220);
    await settle();
    expect(button(/^Document statistics/).textContent!.trim()).toBe('5 words');
  });
});

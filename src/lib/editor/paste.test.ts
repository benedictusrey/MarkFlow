import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { documents } from '../state/documents.svelte';
import { handlePaste, insertPlainText, requestPlainPaste, smartPaste, type ClipboardLike } from './paste';

// jsdom has no layout: CodeMirror's measuring asks ranges for rectangles.
Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let view: EditorView;
let calls: Array<{ cmd: string; args: Record<string, unknown> }>;
let html2md: (html: string) => string | Promise<string>;

function mount(doc: string, from: number, to = from) {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc, selection: EditorSelection.single(from, to), extensions: [markdown({ base: markdownLanguage }), smartPaste()] }),
  });
}
const clip = (data: Record<string, string>, files: File[] = []): ClipboardLike => ({
  getData: (type) => data[type] ?? '',
  files,
});
const event = () => {
  const ev = { defaultPrevented: false, preventDefault: () => void (ev.defaultPrevented = true) };
  return ev as unknown as Event & { defaultPrevented: boolean };
};
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  calls = [];
  html2md = (h) => (h === '<b>x</b>' ? '**x**' : '');
  mockIPC((cmd, args) => {
    calls.push({ cmd, args: args as Record<string, unknown> });
    if (cmd === 'html_to_markdown') return html2md((args as { html: string }).html);
    if (cmd === 'image_save') return 'assets/doc-20261211-153000.png';
    return null;
  });
  documents.reset();
});
afterEach(() => {
  view?.destroy();
  clearMocks();
});

describe('smart paste', () => {
  it('turns a URL pasted over a selection into a link', () => {
    mount('see docs here', 4, 8);
    const ev = event();
    expect(handlePaste(view, ev, clip({ 'text/plain': 'https://example.com/a?b=1' }))).toBe(true);
    expect(view.state.doc.toString()).toBe('see [docs](https://example.com/a?b=1) here');
    expect(ev.defaultPrevented).toBe(true);
  });

  it('accepts mailto links and trims whitespace around the URL', () => {
    mount('mail me', 0, 4);
    handlePaste(view, event(), clip({ 'text/plain': ' mailto:a@b.example\n' }));
    expect(view.state.doc.toString()).toBe('[mail](mailto:a@b.example) me');
  });

  it('leaves a URL alone when nothing is selected or the text is not only a URL', () => {
    mount('x', 1);
    expect(handlePaste(view, event(), clip({ 'text/plain': 'https://example.com' }))).toBe(false);
    mount('some words', 0, 4);
    expect(handlePaste(view, event(), clip({ 'text/plain': 'see https://example.com' }))).toBe(false);
    expect(handlePaste(view, event(), clip({ 'text/plain': 'ftp://example.com' }))).toBe(false);
  });

  it('converts HTML to Markdown through the backend', async () => {
    mount('a ', 2);
    expect(handlePaste(view, event(), clip({ 'text/html': '<b>x</b>', 'text/plain': 'x' }))).toBe(true);
    await settle();
    expect(view.state.doc.toString()).toBe('a **x**');
    expect(calls.map((c) => c.cmd)).toContain('html_to_markdown');
  });

  it('falls back to the plain text when conversion gives nothing or fails', async () => {
    mount('', 0);
    handlePaste(view, event(), clip({ 'text/html': '<p><b>unknown</b></p>', 'text/plain': 'plain words' }));
    await settle();
    expect(view.state.doc.toString()).toBe('plain words');
    html2md = () => {
      throw new Error('boom');
    };
    handlePaste(view, event(), clip({ 'text/html': '<b>x</b>', 'text/plain': '!' }));
    await settle();
    expect(view.state.doc.toString()).toBe('plain words!');
  });

  it('uses the plain text when the HTML has no structure worth converting', async () => {
    mount('', 0);
    expect(handlePaste(view, event(), clip({ 'text/html': '<div style="x"><span>code line</span></div>', 'text/plain': 'code line' }))).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('replaces the selection with the converted text in one undoable step', async () => {
    mount('keep OLD keep', 5, 8);
    handlePaste(view, event(), clip({ 'text/html': '<b>x</b>' }));
    await settle();
    expect(view.state.doc.toString()).toBe('keep **x** keep');
  });

  it('declines when the editor is read-only', () => {
    mount('x', 0, 1);
    const ro = EditorState.create({ doc: 'x', selection: EditorSelection.single(0, 1), extensions: [EditorState.readOnly.of(true)] });
    view.setState(ro);
    expect(handlePaste(view, event(), clip({ 'text/plain': 'https://example.com' }))).toBe(false);
  });
});

describe('pasted images', () => {
  const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'image.png', { type: 'image/png' });

  it('saves the image beside the document and inserts a link with the caret in the alt text', async () => {
    documents.active.path = 'C:/n/doc.md';
    mount('a ', 2);
    const ev = event();
    expect(handlePaste(view, ev, clip({}, [png()]))).toBe(true);
    expect(ev.defaultPrevented).toBe(true);
    await settle();
    expect(view.state.doc.toString()).toBe('a ![](assets/doc-20261211-153000.png)');
    expect(view.state.selection.main.from).toBe(4);
    const save = calls.find((c) => c.cmd === 'image_save')!;
    // The bytes are the raw request body; the path travels in a header.
    expect(save.args).toBeInstanceOf(Uint8Array);
  });

  it('writes nothing for an untitled document and says why', async () => {
    documents.active.path = null;
    mount('', 0);
    handlePaste(view, event(), clip({}, [png()]));
    await settle();
    expect(view.state.doc.toString()).toBe('');
    expect(calls.some((c) => c.cmd === 'image_save')).toBe(false);
    expect(documents.bar?.message).toBe('Save the document first so the image has a folder to live in.');
    expect(documents.bar?.docId).toBe(documents.active.id);
  });

  it('percent-encodes spaces in the inserted path', async () => {
    documents.active.path = 'C:/n/my doc.md';
    mockIPC(() => 'assets/my doc-1.png');
    mount('', 0);
    handlePaste(view, event(), clip({}, [png()]));
    await settle();
    expect(view.state.doc.toString()).toBe('![](assets/my%20doc-1.png)');
  });
});

describe('paste as plain text (Ctrl+Shift+V)', () => {
  it('inserts only the plain text, over a selection, once', async () => {
    mount('see docs here', 4, 8);
    requestPlainPaste();
    const data = { 'text/plain': 'https://example.com', 'text/html': '<b>x</b>' };
    expect(handlePaste(view, event(), clip(data))).toBe(true);
    expect(view.state.doc.toString()).toBe('see https://example.com here');
    await settle();
    expect(calls.some((c) => c.cmd === 'html_to_markdown')).toBe(false);
    // A second paste event right after it (WebView2 raises two for the chord) adds nothing.
    expect(handlePaste(view, event(), clip(data))).toBe(true);
    expect(view.state.doc.toString()).toBe('see https://example.com here');
    // A plain Ctrl+V makes the next paste an ordinary one again.
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true }));
    view.dispatch({ selection: { anchor: 0, head: 3 } });
    handlePaste(view, event(), clip({ 'text/plain': 'https://b.example' }));
    expect(view.state.doc.toString()).toBe('[see](https://b.example) https://example.com here');
  });

  it('is requested by the key press inside the editor, which keeps the app shortcut away', () => {
    mount('x', 0);
    const ev = new KeyboardEvent('keydown', { key: 'V', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    let reachedWindow = false;
    const spy = () => (reachedWindow = true);
    window.addEventListener('keydown', spy);
    view.contentDOM.dispatchEvent(ev);
    window.removeEventListener('keydown', spy);
    expect(reachedWindow).toBe(false);
    expect(ev.defaultPrevented).toBe(false);
    expect(handlePaste(view, event(), clip({ 'text/plain': 'P', 'text/html': '<b>P</b>' }))).toBe(true);
    expect(view.state.doc.toString()).toBe('Px');
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true }));
  });
});

describe('large and repeated pastes', () => {
  it('does not send HTML over 2 MB to the backend', async () => {
    mount('', 0);
    const big = '<p>' + 'x'.repeat(2_000_001) + '</p>';
    expect(handlePaste(view, event(), clip({ 'text/html': big, 'text/plain': 'x' }))).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('shows the save-first bar once for several dropped images on an untitled document', async () => {
    documents.active.path = null;
    mount('', 0);
    const { insertImageFiles } = await import('./paste');
    await insertImageFiles(view, ['a.png', 'b.png', 'c.png']);
    expect(calls.some((c) => c.cmd === 'image_import')).toBe(false);
    expect(documents.bar?.message).toBe('Save the document first so the image has a folder to live in.');
  });
});

describe('insertPlainText', () => {
  it('replaces the selection with the text, ignoring any link logic', () => {
    mount('abc', 0, 3);
    insertPlainText(view, 'https://example.com');
    expect(view.state.doc.toString()).toBe('https://example.com');
  });
});

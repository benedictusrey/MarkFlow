import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { undo } from '@codemirror/commands';
import { createEditor, type EditorHandle } from './createEditor';

let host: HTMLElement;
let ed: EditorHandle;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  ed?.destroy();
  host.remove();
  vi.useRealTimers();
});

const type = (text: string, at = ed.view.state.doc.length) => ed.view.dispatch({ changes: { from: at, insert: text }, userEvent: 'input.type' });

describe('createEditor', () => {
  it('exposes the document, a labelled content element and focus', () => {
    ed = createEditor(host, 'hello', { label: 'Document' });
    expect(ed.getText()).toBe('hello');
    const content = host.querySelector('.cm-content')!;
    expect(content.getAttribute('aria-label')).toBe('Document');
    ed.focus();
    expect(document.activeElement).toBe(content);
  });

  it('shows a hint while there is no text, and never as part of the text', () => {
    ed = createEditor(host, '', { hint: 'Start writing.' });
    const content = host.querySelector('.cm-content')!;
    expect(content.getAttribute('data-hint')).toBe('Start writing.');
    expect(content.textContent).toBe('');
    type('a');
    expect(content.hasAttribute('data-hint')).toBe(false);
    ed.setText('');
    expect(content.getAttribute('data-hint')).toBe('Start writing.');
  });

  it('reports each typed change and not its own external updates', () => {
    ed = createEditor(host, 'hello', {});
    const seen: string[] = [];
    ed.onChange((text) => seen.push(text));
    type('!');
    expect(seen).toEqual(['hello!']);
    ed.setText('hello world');
    expect(ed.getText()).toBe('hello world');
    expect(seen).toEqual(['hello!']);
  });

  it('an external text change is one undo step and keeps the caret in place', () => {
    ed = createEditor(host, 'one two three', {});
    ed.view.dispatch({ selection: { anchor: 13 } });
    ed.setText('ONE two three');
    expect(ed.view.state.selection.main.head).toBe(13);
    ed.setText('ONE two three, four');
    expect(ed.view.state.selection.main.head).toBe(13);
    expect(undo(ed.view)).toBe(true);
    expect(ed.getText()).toBe('ONE two three');
    expect(undo(ed.view)).toBe(true);
    expect(ed.getText()).toBe('one two three');
  });

  it('keeps a separate undo history per document across a tab switch', () => {
    ed = createEditor(host, 'aaa', { docId: 'a' });
    type('1');
    ed.setDocument('b', 'bbb');
    expect(ed.getText()).toBe('bbb');
    expect(undo(ed.view)).toBe(false);
    type('2');
    ed.setDocument('a', 'aaa1');
    expect(ed.getText()).toBe('aaa1');
    expect(undo(ed.view)).toBe(true);
    expect(ed.getText()).toBe('aaa');
    ed.setDocument('b', 'bbb2');
    expect(ed.getText()).toBe('bbb2');
    expect(undo(ed.view)).toBe(true);
    expect(ed.getText()).toBe('bbb');
  });

  it('applies the store text to a cached document that changed while it was away', () => {
    ed = createEditor(host, 'aaa', { docId: 'a' });
    ed.setDocument('b', 'bbb');
    ed.setDocument('a', 'aaa changed on disk');
    expect(ed.getText()).toBe('aaa changed on disk');
    expect(undo(ed.view)).toBe(true);
    expect(ed.getText()).toBe('aaa');
  });

  it('drops a closed document so reopening it starts fresh', () => {
    ed = createEditor(host, 'aaa', { docId: 'a' });
    type('1');
    ed.setDocument('b', 'bbb');
    ed.dropDocument('a');
    ed.setDocument('a', 'aaa1');
    expect(undo(ed.view)).toBe(false);
  });

  it('pushes immediately below 1 MB and debounces 150 ms above it', () => {
    vi.useFakeTimers();
    ed = createEditor(host, 'x'.repeat(1_000_001), {});
    const seen: number[] = [];
    ed.onChange((t) => seen.push(t.length));
    type('a', 0);
    type('b', 0);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(149);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(2);
    expect(seen).toEqual([1_000_003]);
  });

  it('flushes a pending push before switching documents', () => {
    vi.useFakeTimers();
    ed = createEditor(host, 'x'.repeat(1_000_001), { docId: 'big' });
    const seen: Array<[string, number]> = [];
    ed.onChange((t, id) => seen.push([id, t.length]));
    type('a', 0);
    ed.setDocument('small', 'hi');
    expect(seen).toEqual([['big', 1_000_002]]);
    vi.advanceTimersByTime(500);
    expect(seen).toHaveLength(1);
  });

  it('wires line numbers and word wrap from options', () => {
    ed = createEditor(host, 'a', { lineNumbers: false, wordWrap: true });
    expect(host.querySelector('.cm-gutters')).toBeNull();
    expect(host.querySelector('.cm-content')!.classList.contains('cm-lineWrapping')).toBe(true);
    ed.setOptions({ lineNumbers: true, wordWrap: false });
    expect(host.querySelector('.cm-lineNumbers')).toBeTruthy();
    expect(host.querySelector('.cm-content')!.classList.contains('cm-lineWrapping')).toBe(false);
    // Options follow the editor into a document opened later.
    ed.setDocument('b', 'b');
    expect(host.querySelector('.cm-lineNumbers')).toBeTruthy();
  });

  it('does not bind the app shortcuts', () => {
    ed = createEditor(host, 'a', {});
    for (const key of ['s', 'o', 'n', 'w']) {
      const e = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true });
      ed.view.contentDOM.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(false);
    }
    const tab = new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true, cancelable: true });
    ed.view.contentDOM.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
  });

  it('flush() hands over a pending push at once, and destroy() and dropDocument() flush too', () => {
    vi.useFakeTimers();
    ed = createEditor(host, 'x'.repeat(50), { debounceFrom: 10, docId: 'a' });
    const seen: string[] = [];
    ed.onChange((t, id) => seen.push(`${id}:${t.length}`));
    type('1');
    expect(seen).toEqual([]);
    ed.flush();
    expect(seen).toEqual(['a:51']);
    ed.flush();
    expect(seen).toHaveLength(1);
    type('2');
    ed.destroy();
    expect(seen).toEqual(['a:51', 'a:52']);
    ed = createEditor(host, 'x'.repeat(50), { debounceFrom: 10, docId: 'b' });
    ed.onChange((t, id) => seen.push(`${id}:${t.length}`));
    ed.setDocument('c', 'c');
    type('!');
    ed.setDocument('b', 'x'.repeat(50));
    ed.dropDocument('c');
    expect(seen.slice(2)).toEqual(['c:2']);
  });

  it('setText flushes the typing before applying the outside change', () => {
    vi.useFakeTimers();
    ed = createEditor(host, 'x'.repeat(50), { debounceFrom: 10 });
    const seen: string[] = [];
    ed.onChange((t) => seen.push(t));
    type('!');
    ed.setText('replaced');
    expect(seen).toEqual(['x'.repeat(50) + '!']);
    expect(ed.getText()).toBe('replaced');
    vi.advanceTimersByTime(500);
    expect(seen).toHaveLength(1);
  });

  it('queues an outside change while an IME composition is open and applies the latest afterwards', () => {
    vi.useFakeTimers();
    ed = createEditor(host, 'abc', {});
    const input = (ed.view as unknown as { inputState: { composing: number } }).inputState;
    input.composing = 1;
    expect(ed.view.composing).toBe(true);
    ed.setText('first');
    ed.setText('second');
    expect(ed.getText()).toBe('abc');
    input.composing = -1;
    ed.view.contentDOM.dispatchEvent(new Event('compositionend'));
    vi.advanceTimersByTime(10);
    expect(ed.getText()).toBe('second');
  });

  it('does not make a spurious undo step for text with CR line endings', () => {
    ed = createEditor(host, 'a\r\nb\rc', { docId: 'a' });
    expect(ed.getText()).toBe('a\nb\nc');
    ed.setDocument('b', 'x');
    ed.setDocument('a', 'a\r\nb\rc');
    expect(undo(ed.view)).toBe(false);
    ed.setText('a\r\nb\rc');
    expect(undo(ed.view)).toBe(false);
  });

  it('drops an outside text queued during composition if the tab was switched away', () => {
    vi.useFakeTimers();
    ed = createEditor(host, 'old', { docId: 'a' });
    const input = (ed.view as unknown as { inputState: { composing: number } }).inputState;
    input.composing = 1;
    ed.setText('outside for a');
    ed.setDocument('b', 'bbb');
    input.composing = -1;
    ed.view.contentDOM.dispatchEvent(new Event('compositionend'));
    vi.advanceTimersByTime(100);
    expect(ed.getText()).toBe('bbb');
    // Back on the first document, it is re-synced from the store text.
    ed.setDocument('a', 'outside for a');
    expect(ed.getText()).toBe('outside for a');
  });

  it('after a queued outside text is applied, the store holds what the view shows', () => {
    vi.useFakeTimers();
    ed = createEditor(host, 'abc', { docId: 'a' });
    let store = 'abc';
    ed.onChange((t) => (store = t));
    const input = (ed.view as unknown as { inputState: { composing: number } }).inputState;
    input.composing = 1;
    ed.setText('outside');
    type('あ'); // composition commits text meanwhile; the store gets it
    expect(store).toBe('abcあ');
    input.composing = -1;
    ed.view.contentDOM.dispatchEvent(new Event('compositionend'));
    vi.advanceTimersByTime(100);
    expect(ed.getText()).toBe('outside');
    expect(store).toBe(ed.getText());
  });
});

describe('history keys', () => {
  it('bind undo and redo only: no Mod-u or Alt-u, which would swallow keys the app uses', async () => {
    const { editorKeys } = await import('./createEditor');
    const keys = editorKeys.flatMap((k) => [k.key, k.win, k.linux, k.mac].filter((x): x is string => !!x));
    expect(keys).toEqual(expect.arrayContaining(['Mod-z', 'Mod-y']));
    for (const k of keys) expect(['Mod-u', 'Alt-u', 'Mod-Shift-u']).not.toContain(k);
  });
});

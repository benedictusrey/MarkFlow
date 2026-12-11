import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { documents } from '../state/documents.svelte';
import Editor from './Editor.svelte';

const calls: string[] = [];

beforeEach(() => {
  calls.length = 0;
  mockIPC((cmd) => {
    calls.push(cmd);
    return null;
  });
  documents.reset();
});
afterEach(() => {
  cleanup();
  clearMocks();
});

const view = (): EditorView => EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-editor')!)!;
const type = (text: string) => view().dispatch({ changes: { from: view().state.doc.length, insert: text }, userEvent: 'input.type' });

describe('Editor', () => {
  it('shows the active document, labelled and focused', () => {
    documents.setText(documents.active.id, 'hello');
    render(Editor);
    const content = document.querySelector('.cm-content')!;
    expect(content.getAttribute('aria-label')).toBe('Document');
    expect(content.textContent).toBe('hello');
    expect(document.activeElement).toBe(content);
  });

  it('pushes typing to the store as it happens, without feeding it back', async () => {
    render(Editor);
    type('abc');
    expect(documents.active.text).toBe('abc');
    await tick();
    expect(view().state.doc.toString()).toBe('abc');
    expect(undo(view())).toBe(true);
    expect(view().state.doc.toString()).toBe('');
  });

  it('applies a text change made in the store as one undo step, keeping the caret', async () => {
    documents.setText(documents.active.id, 'one two three');
    render(Editor);
    view().dispatch({ selection: { anchor: 13 } });
    documents.setText(documents.active.id, 'ONE two three');
    await tick();
    expect(view().state.doc.toString()).toBe('ONE two three');
    expect(view().state.selection.main.head).toBe(13);
    expect(undo(view())).toBe(true);
    expect(view().state.doc.toString()).toBe('one two three');
  });

  it('keeps undo history per tab and focuses the editor on a switch', async () => {
    const a = documents.active.id;
    render(Editor);
    type('A');
    const b = documents.newUntitled();
    await tick();
    expect(view().state.doc.toString()).toBe('');
    type('B');
    documents.activate(a);
    await tick();
    expect(view().state.doc.toString()).toBe('A');
    expect(document.activeElement).toBe(document.querySelector('.cm-content'));
    expect(undo(view())).toBe(true);
    expect(documents.list.find((d) => d.id === a)!.text).toBe('');
    documents.activate(b);
    await tick();
    expect(view().state.doc.toString()).toBe('B');
  });

  it('saves the last keystroke of a debounced (1 MB) document even when saved at once', async () => {
    const saved: string[] = [];
    mockIPC((cmd, args) => {
      if (cmd === 'doc_save') {
        saved.push((args as { text: string }).text);
        return { mtime: 1, size: 1 };
      }
      return null;
    });
    const d = documents.list[0]!;
    d.path = 'C:\\notes\\big.md';
    d.text = 'x'.repeat(1_000_001);
    d.savedText = d.text;
    render(Editor);
    view().dispatch({ changes: { from: 0, insert: 'LAST' }, userEvent: 'input.type' });
    expect(documents.active.text.startsWith('LAST')).toBe(false); // still pending
    await documents.save(d.id);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.startsWith('LAST')).toBe(true);
  });

  it('a store reload right after typing in a debounced document sees the typing first', async () => {
    const d = documents.list[0]!;
    d.text = 'x'.repeat(1_000_001);
    render(Editor);
    view().dispatch({ changes: { from: 0, insert: 'T' }, userEvent: 'input.type' });
    const seen: string[] = [];
    const real = documents.setText.bind(documents);
    documents.setText = (id, text) => {
      seen.push(text);
      real(id, text);
    };
    documents.list[0]!.text = 'reloaded'; // external change arrives before the 150 ms pause
    await tick();
    expect(seen[0]!.startsWith('T')).toBe(true);
    expect(documents.active.text).toBe('reloaded');
    expect(view().state.doc.toString()).toBe('reloaded');
  });
});

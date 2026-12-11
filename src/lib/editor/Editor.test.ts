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

  it('asks the backend to allow the document folder for images', async () => {
    documents.list[0]!.path = 'C:\\notes\\a.md';
    render(Editor);
    await tick();
    expect(calls).toContain('asset_allow_dir');
  });
});

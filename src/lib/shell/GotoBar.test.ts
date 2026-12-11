import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { setActiveEditor } from '../editor/active';
import { createEditor, type EditorHandle } from '../editor/createEditor';
import { ui } from '../state/ui.svelte';
import GotoBar from './GotoBar.svelte';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let host: HTMLElement;
let ed: EditorHandle;
const input = () => document.querySelector<HTMLInputElement>('input[type="number"]')!;
const line = () => ed.view.state.doc.lineAt(ed.view.state.selection.main.head).number;

beforeEach(() => {
  ui.mode = 'markdown';
  ui.split = false;
  ui.gotoLine = true;
  host = document.createElement('div');
  document.body.append(host);
  ed = createEditor(host, 'a\nb\nc\nd\ne\n', { docId: 'd' });
  setActiveEditor(ed);
});
afterEach(() => {
  cleanup();
  setActiveEditor(null);
  ed.destroy();
  host.remove();
});

describe('Go to line bar', () => {
  it('is a labelled number input limited to the lines of the document, with the focus in it', async () => {
    render(GotoBar);
    await tick();
    expect(input().getAttribute('aria-label')).toBe('Line number');
    expect(input().max).toBe('6');
    expect(input().min).toBe('1');
    expect(document.activeElement).toBe(input());
  });

  it('moves the caret on Enter and closes, returning the focus to the editor', async () => {
    render(GotoBar);
    await tick();
    await fireEvent.input(input(), { target: { value: '4' } });
    await fireEvent.keyDown(input(), { key: 'Enter' });
    expect(line()).toBe(4);
    expect(ui.gotoLine).toBe(false);
    expect(host.contains(document.activeElement)).toBe(true);
  });

  it('closes on Escape without moving', async () => {
    render(GotoBar);
    await tick();
    await fireEvent.input(input(), { target: { value: '5' } });
    await fireEvent.keyDown(input(), { key: 'Escape' });
    expect(line()).toBe(1);
    expect(ui.gotoLine).toBe(false);
  });

  it('keeps the bar open on an empty or invalid entry', async () => {
    render(GotoBar);
    await tick();
    await fireEvent.keyDown(input(), { key: 'Enter' });
    expect(ui.gotoLine).toBe(true);
    expect(line()).toBe(1);
  });
});

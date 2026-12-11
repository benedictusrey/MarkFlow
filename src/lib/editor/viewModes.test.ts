import { undoDepth } from '@codemirror/commands';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditor, type EditorHandle } from './createEditor';
import { previewStyle } from './stylePreview';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let host: HTMLElement;
let ed: EditorHandle;
const DOC = 'one\ntwo\n\nthree\nfour\n\nfive';
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  ed = createEditor(host, DOC, { docId: 'd' });
});
afterEach(() => {
  ed.destroy();
  host.remove();
});

const dimmed = () => [...ed.view.contentDOM.querySelectorAll('.cm-line.cm-md-dim')].map((l) => l.textContent);

describe('focus mode', () => {
  it('dims every line but the current paragraph, through a compartment (same view, same DOM)', () => {
    const view = ed.view;
    const dom = view.dom;
    ed.setOptions({ focusMode: true });
    expect(ed.view).toBe(view);
    expect(ed.view.dom).toBe(dom);
    expect(dimmed()).toEqual(['', 'three', 'four', '', 'five']);
    ed.view.dispatch({ selection: { anchor: DOC.indexOf('four') } });
    expect(dimmed()).toEqual(['one', 'two', '', '', 'five']);
    ed.setOptions({ focusMode: false });
    expect(dimmed()).toEqual([]);
  });
  it('only changes appearance: no document change, nothing to undo', () => {
    ed.setOptions({ focusMode: true });
    ed.view.dispatch({ selection: { anchor: 6 } });
    expect(ed.getText()).toBe(DOC);
    expect(undoDepth(ed.view.state)).toBe(0);
  });
});

describe('typewriter scrolling', () => {
  it('switches with a compartment and keeps the caret line centred after a move', () => {
    const view = ed.view;
    ed.setOptions({ typewriter: true });
    expect(ed.view).toBe(view);
    expect(view.dom.classList.contains('cm-typewriter')).toBe(true);
    const spy = vi.spyOn(view, 'requestMeasure');
    view.dispatch({ selection: { anchor: 5 } });
    expect(spy).toHaveBeenCalled();
    ed.setOptions({ typewriter: false });
    expect(view.dom.classList.contains('cm-typewriter')).toBe(false);
  });
});

describe('syntax marks always', () => {
  it('keeps the marks showing away from the caret, and folds them again when switched off', () => {
    ed.setText('a **bold** b');
    ed.view.dispatch({ selection: { anchor: 0 } });
    expect(ed.view.contentDOM.textContent).toBe('a bold b');
    ed.setOptions({ syntaxMarks: true });
    expect(ed.view.contentDOM.textContent).toBe('a **bold** b');
    ed.setOptions({ syntaxMarks: false });
    expect(ed.view.contentDOM.textContent).toBe('a bold b');
  });
});

describe('options survive a change of document', () => {
  it('applies the current view modes to a document opened later', () => {
    ed.setOptions({ focusMode: true, typewriter: true, syntaxMarks: true });
    ed.setDocument('other', 'x **y** z\n\nsecond');
    expect(ed.view.dom.classList.contains('cm-typewriter')).toBe(true);
    expect(ed.view.contentDOM.textContent).toContain('**y**');
    expect(dimmed()).toContain('second');
  });
});

describe('style preview', () => {
  it('shows a heading style on the caret line without touching the document or the undo history', () => {
    ed.view.dispatch({ selection: { anchor: 1 } });
    previewStyle(ed.view, 2);
    expect(ed.view.contentDOM.querySelector('.cm-line.cm-md-pv2')?.textContent).toBe('one');
    expect(ed.getText()).toBe(DOC);
    expect(undoDepth(ed.view.state)).toBe(0);
    previewStyle(ed.view, null);
    expect(ed.view.contentDOM.querySelector('.cm-md-pv2')).toBeNull();
    expect(ed.getText()).toBe(DOC);
  });
  it('replaces one preview with the next, and moves with the caret line', () => {
    previewStyle(ed.view, 1);
    previewStyle(ed.view, 3);
    expect(ed.view.contentDOM.querySelectorAll('.cm-md-pv1').length).toBe(0);
    expect(ed.view.contentDOM.querySelectorAll('.cm-md-pv3').length).toBe(1);
  });
});

describe('Find and replace', () => {
  it('opens the search panel with the app labels', async () => {
    const { openSearchPanel } = await import('@codemirror/search');
    openSearchPanel(ed.view);
    const panel = ed.view.dom.querySelector('.cm-search');
    expect(panel).toBeTruthy();
    expect(panel!.querySelector('input[name="search"]')!.getAttribute('placeholder')).toBe('Find');
    expect(panel!.querySelector('input[name="replace"]')!.getAttribute('placeholder')).toBe('Replace');
  });
});

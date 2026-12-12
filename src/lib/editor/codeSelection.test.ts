import { forceParsing, syntaxTree } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEditor, type EditorHandle } from './createEditor';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

const DOC = 'plain words\n\n```js\nconst a = 1;\nlet b = 2;\n```\n\nand `inline code` here\n';
let host: HTMLElement;
let ed: EditorHandle;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  ed = createEditor(host, DOC, { docId: 'd' });
});
afterEach(() => {
  ed.destroy();
  host.remove();
});

const selected = () => [...host.querySelectorAll('.cm-md-sel')].map((e) => e.textContent).join('');
const select = (from: number, to: number) => ed.view.dispatch({ selection: { anchor: from, head: to } });

// CodeMirror draws the selection behind the lines, and a code background is opaque: the selection is drawn again, as
// a translucent fill on the text itself, wherever it touches code.
describe('the selection inside code', () => {
  it('is marked on the selected text of a fenced block, line by line', () => {
    const from = DOC.indexOf('const');
    const to = DOC.indexOf('2;') + 2;
    select(from, to);
    expect(selected()).toBe(DOC.slice(from, to).replace(/\n/g, ''));
    expect(host.querySelectorAll('.cm-md-sel').length).toBeGreaterThanOrEqual(2);
  });
  it('is marked inside inline code', () => {
    const from = DOC.indexOf('inline code');
    select(from, from + 6);
    expect(selected()).toBe('inline');
  });
  it('covers only the code part of a selection that starts in plain text', () => {
    select(0, DOC.indexOf('const') + 5);
    expect(selected()).toContain('const');
    expect(selected()).not.toContain('plain');
  });
  it('is not there for plain text, for no selection, or after the selection is gone', () => {
    select(0, 5);
    expect(selected()).toBe('');
    select(DOC.indexOf('const'), DOC.indexOf('const') + 5);
    expect(selected()).toBe('const');
    select(DOC.indexOf('const'), DOC.indexOf('const'));
    expect(selected()).toBe('');
  });
  it('is drawn above the opaque code background: it is a span in the line, not the layer behind', () => {
    select(DOC.indexOf('const'), DOC.indexOf('const') + 5);
    const span = host.querySelector('.cm-md-sel')!;
    expect(span.closest('.cm-line.cm-md-codeblock')).toBeTruthy();
  });
  it('is drawn once the syntax tree has caught up, with no change to the selection or the text', () => {
    ed.destroy();
    host.replaceChildren();
    // A long document with the code block at the end: scrolled there, the parser has not got that far yet.
    const doc = 'word word word\n'.repeat(4000) + '```js\nconst a = 1;\n```\n';
    ed = createEditor(host, doc, { docId: 'long' });
    const at = doc.indexOf('const');
    ed.view.dispatch({ selection: { anchor: at, head: at + 5 }, effects: EditorView.scrollIntoView(at) });
    expect(host.querySelectorAll('.cm-md-sel')).toHaveLength(0);
    const before = syntaxTree(ed.view.state);
    forceParsing(ed.view, doc.length, 5000);
    expect(syntaxTree(ed.view.state)).not.toBe(before);
    expect(selected()).toBe('const');
  });
});

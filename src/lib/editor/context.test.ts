import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEditor, type EditorHandle } from './createEditor';
import { editorContext, subscribeContext, trackEditor } from './context';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

const DOC = 'Intro text\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet x = 1;\n```\n\nSee [docs](https://x.test) and ![alt](pic.png).\n';
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

let host: HTMLElement;
let ed: EditorHandle;
let stop: () => void;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  ed = createEditor(host, DOC);
  stop = trackEditor(ed);
});
afterEach(() => {
  stop();
  ed.destroy();
  host.remove();
});

const caretAt = (needle: string, offset = 0) => ed.view.dispatch({ selection: { anchor: DOC.indexOf(needle) + offset } });
const kinds = () => [...editorContext().kinds].sort();

describe('editorContext', () => {
  it('starts empty, with the caret in plain text', async () => {
    await frame();
    expect(kinds()).toEqual([]);
  });

  it('names the elements the caret is in', async () => {
    caretAt('| 1 |', 2);
    await frame();
    expect(kinds()).toEqual(['table']);
    caretAt('let x', 2);
    await frame();
    expect(kinds()).toEqual(['code']);
    caretAt('docs', 1);
    await frame();
    expect(kinds()).toEqual(['link']);
    caretAt('alt', 1);
    await frame();
    expect(kinds()).toEqual(['image']);
    caretAt('Intro', 2);
    await frame();
    expect(kinds()).toEqual([]);
  });

  it('is not updated inside the transaction, only in the next frame', async () => {
    const seen: string[][] = [];
    const off = subscribeContext(() => seen.push(kinds()));
    caretAt('| 1 |', 2);
    expect(kinds()).toEqual([]);
    expect(seen).toEqual([]);
    await frame();
    expect(kinds()).toEqual(['table']);
    expect(seen).toEqual([['table']]);
    off();
  });

  it('coalesces many changes in one frame into one update, and says nothing when nothing changed', async () => {
    let calls = 0;
    const off = subscribeContext(() => calls++);
    for (let i = 0; i < 20; i++) caretAt('| 1 |', 2 + (i % 2));
    await frame();
    expect(calls).toBe(1);
    caretAt('| 1 |', 3);
    await frame();
    expect(calls).toBe(1);
    off();
  });

  it('follows typing: a pipe table typed into plain text becomes a table', async () => {
    const end = ed.view.state.doc.length;
    ed.view.dispatch({ changes: { from: end, insert: '\n| h |\n|---|\n| c |' }, selection: { anchor: end + 10 } });
    await frame();
    expect(kinds()).toEqual(['table']);
  });
});

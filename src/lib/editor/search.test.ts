import { openSearchPanel } from '@codemirror/search';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEditor, type EditorHandle } from './createEditor';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let host: HTMLElement;
let ed: EditorHandle;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  ed = createEditor(host, 'alpha beta alpha', { docId: 'd' });
});
afterEach(() => {
  ed.destroy();
  host.remove();
});

describe('search panel', () => {
  it('uses the app’s words and closes on Escape from its fields', async () => {
    await ed.enableSearch();
    openSearchPanel(ed.view);
    const field = ed.view.dom.querySelector<HTMLInputElement>('input[main-field]')!;
    expect(field.placeholder).toBe('Find');
    expect(ed.view.dom.querySelector('input[name="replace"]')!.getAttribute('placeholder')).toBe('Replace');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
    expect(ed.view.dom.querySelector('.cm-search')).toBeNull();
  });
});

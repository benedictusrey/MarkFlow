import { afterEach, describe, expect, it } from 'vitest';
import { blockBrowserMenu } from './contextMenu';

function rightClick(target: Element): boolean {
  const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e.defaultPrevented;
}

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  document.body.innerHTML = '';
});

describe('the browser context menu (F1)', () => {
  it('is suppressed on the page, the preview and the chrome: it offers Refresh and Print', () => {
    stop = blockBrowserMenu(window);
    document.body.innerHTML = '<div class="preview"><p id="p">text</p></div><button id="b">Save</button>';
    expect(rightClick(document.getElementById('p')!)).toBe(true);
    expect(rightClick(document.getElementById('b')!)).toBe(true);
    expect(rightClick(document.body)).toBe(true);
  });

  it('stays in text fields and the editor, where it holds Cut, Copy and Paste', () => {
    stop = blockBrowserMenu(window);
    document.body.innerHTML = '<input id="i"><textarea id="t"></textarea><div contenteditable="true"><p id="e">x</p></div><input id="c" type="checkbox">';
    expect(rightClick(document.getElementById('i')!)).toBe(false);
    expect(rightClick(document.getElementById('t')!)).toBe(false);
    expect(rightClick(document.getElementById('e')!)).toBe(false);
    expect(rightClick(document.getElementById('c')!)).toBe(true);
  });

  it('stops when asked', () => {
    blockBrowserMenu(window)();
    document.body.innerHTML = '<p id="p">x</p>';
    expect(rightClick(document.getElementById('p')!)).toBe(false);
  });
});

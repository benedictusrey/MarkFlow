import { beforeEach, describe, expect, it } from 'vitest';
import { patchBlocks } from './patch';

const p = (line: number, text: string) => `<p data-sourcepos="${line}:1-${line}:9">${text}</p>\n`;
const page = (texts: string[], from = 1) => texts.map((t, i) => p(from + i, t)).join('');
const parse = (html: string) => {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  return tpl.content;
};
let box: HTMLElement;
beforeEach(() => {
  box = document.createElement('article');
});
const show = (html: string) => (box.innerHTML = html);
const texts = Array.from({ length: 200 }, (_, i) => `t${i}`);

describe('patchBlocks', () => {
  // Morphing the whole page for one keystroke was the 98 ms task while typing in split view.
  it('touches only the block that changed', async () => {
    show(page(texts));
    const before = [...box.children];
    const seen: Node[] = [];
    const watch = new MutationObserver((l) => l.forEach((m) => seen.push(m.target)));
    watch.observe(box, { subtree: true, childList: true, attributes: true, characterData: true });
    const next = texts.map((t, i) => (i === 100 ? 'changed' : t));
    expect(patchBlocks(box, page(texts), page(next), 0, parse)).toBe(true);
    watch.takeRecords().forEach((m) => seen.push(m.target));
    watch.disconnect();
    expect(box.children[100]!.textContent).toBe('changed');
    expect([...box.children]).toEqual(before);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((n) => before[100]!.contains(n))).toBe(true);
  });

  it('a line added above moves the source lines of what follows without replacing it', () => {
    show(page(texts));
    const before = [...box.children];
    const next = p(1, 'new') + page(texts, 3);
    expect(patchBlocks(box, page(texts), next, 0, parse)).toBe(true);
    expect(box.children).toHaveLength(201);
    expect([...box.children].slice(1)).toEqual(before);
    expect(box.children[1]!.getAttribute('data-sourcepos')).toBe('3:1-3:9');
    expect(box.children[200]!.getAttribute('data-sourcepos')).toBe('202:1-202:9');
  });

  it('ends with the same page as putting the new HTML in, for adding, removing and changing kind', () => {
    const cases: Array<[string, string]> = [
      [page(['a', 'b', 'c']), page(['a', 'c'])],
      [page(['a']), page(['a', 'b', 'c'])],
      [page(['a', 'b']), p(1, 'a') + '<h2 data-sourcepos="2:1-2:4">b</h2>\n'],
      [page(['a', 'b']), ''],
      [`<ul data-sourcepos="1:1-2:3">\n<li data-sourcepos="1:1-1:3">x</li>\n<li data-sourcepos="2:1-2:3">y</li>\n</ul>\n` + p(4, 'z'), `<ul data-sourcepos="1:1-3:3">\n<li data-sourcepos="1:1-1:3">x</li>\n<li data-sourcepos="2:1-2:3">n</li>\n<li data-sourcepos="3:1-3:3">y</li>\n</ul>\n` + p(5, 'z')],
    ];
    for (const [a, b] of cases) {
      show(a);
      expect(patchBlocks(box, a, b, 0, parse)).toBe(true);
      const want = document.createElement('article');
      want.innerHTML = b;
      expect([...box.children].map((e) => e.outerHTML)).toEqual([...want.children].map((e) => e.outerHTML));
    }
  });

  it('leaves the elements before the blocks (the properties card) alone', () => {
    show('<details class="mf-props"></details>' + page(['a', 'b']));
    expect(patchBlocks(box, page(['a', 'b']), page(['a', 'c']), 1, parse)).toBe(true);
    expect([...box.children].map((e) => e.textContent)).toEqual(['', 'a', 'c']);
  });

  it('changes nothing and says so when the page is not what it was told, or most of it changed', () => {
    show(page(['a', 'b']));
    const html = box.innerHTML;
    expect(patchBlocks(box, page(['a']), page(['z']), 0, parse)).toBe(false);
    expect(patchBlocks(box, page(['a', 'b']), 'loose text <b>x</b>', 0, parse)).toBe(false);
    expect(box.innerHTML).toBe(html);
    show(page(texts));
    expect(patchBlocks(box, page(texts), page(texts.map((t) => t + '!')), 0, parse)).toBe(false);
  });
});

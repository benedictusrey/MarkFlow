import { describe, expect, it } from 'vitest';
import { blocks, carryLive, chunkAtLine, chunkWithId, compose, splitChunks, WINDOW_THRESHOLD } from './windowed';

const para = (line: number, text = 'x') => `<p data-sourcepos="${line}:1-${line}:9">${text}</p>\n`;

describe('blocks', () => {
  it('ends a block where its top-level element closes, nested, void and quoted ">" included', () => {
    const html =
      '<h1 data-sourcepos="1:1-1:5"><a href="#a" aria-hidden="true"></a>T</h1>\n' +
      '<p data-sourcepos="3:1-3:9" title="a > b">one<br>two<img src="x.png" alt="1 > 0"></p>\n' +
      '<hr data-sourcepos="5:1-5:3" />\n' +
      '<ul data-sourcepos="7:1-9:3">\n<li data-sourcepos="7:1-7:3"><p>a</p></li>\n<li>b</li>\n</ul>\n' +
      '<pre data-sourcepos="11:1-13:3"><code class="language-js">if (a &lt; b) {}\n</code></pre>\n';
    const b = blocks(html);
    expect(b.map((x) => [x.start, x.last])).toEqual([
      [1, 1],
      [3, 3],
      [5, 5],
      [7, 9],
      [11, 13],
    ]);
    expect(html.slice(b[3]!.end - 5, b[3]!.end)).toBe('</ul>');
  });
});

describe('splitChunks', () => {
  const html = Array.from({ length: 100 }, (_, i) => para(i * 2 + 1, 'y'.repeat(50))).join('');

  it('cuts whole blocks into chunks of about the asked size, losing nothing', () => {
    const chunks = splitChunks(html, 1000);
    expect(chunks.length).toBeGreaterThan(5);
    expect(chunks.map((c) => c.html).join('')).toBe(html);
    for (const c of chunks.slice(0, -1)) expect(c.html.length).toBeGreaterThanOrEqual(1000);
    expect(chunks[0]!.start).toBe(1);
    expect(chunks[1]!.start).toBe(chunks[0]!.end + 2);
    expect(chunks.every((c, i) => c.index === i && c.html.trimEnd().endsWith('</p>'))).toBe(true);
  });

  it('finds the chunk of a source line and of an id', () => {
    const chunks = splitChunks(html.replace('<p data-sourcepos="101:', '<p id="here" data-sourcepos="101:'), 1000);
    const i = chunkAtLine(chunks, 101);
    expect(chunks[i]!.start).toBeLessThanOrEqual(101);
    expect(chunks[i]!.end).toBeGreaterThanOrEqual(101);
    expect(chunkWithId(chunks, 'here')).toBe(i);
    expect(chunkWithId(chunks, 'nowhere')).toBe(-1);
    expect(chunkAtLine(chunks, 1)).toBe(0);
    expect(chunkAtLine(chunks, 10_000)).toBe(chunks.length - 1);
  });

  it('only documents above the threshold are windowed', () => {
    expect(WINDOW_THRESHOLD).toBeGreaterThan(100 * 1024);
  });
});

describe('compose', () => {
  const chunks = splitChunks(Array.from({ length: 40 }, (_, i) => para(i + 1)).join(''), 100);

  it('puts live chunks in as their blocks, marked, and the others as placeholders of their height', () => {
    const html = compose(chunks, new Set([1]), () => 123.4);
    const doc = document.createElement('div');
    doc.innerHTML = html;
    const holds = doc.querySelectorAll('.mf-hold');
    expect(holds.length).toBe(chunks.length - 1);
    expect((holds[0] as HTMLElement).style.blockSize).toBe('123.4px');
    expect(holds[0]!.getAttribute('data-sourcepos')).toBe(`${chunks[0]!.start}:1-${chunks[0]!.end}:1`);
    expect(holds[0]!.getAttribute('aria-hidden')).toBe('true');
    const first = doc.querySelector('p[data-mf-chunk="1"]');
    expect(first?.getAttribute('data-sourcepos')?.startsWith(`${chunks[1]!.start}:`)).toBe(true);
    expect(doc.querySelectorAll('p').length).toBe(chunks[1]!.html.match(/<p /g)!.length);
  });
});

describe('carryLive', () => {
  it('keeps the same source lines live after the chunks moved', () => {
    const before = splitChunks(Array.from({ length: 40 }, (_, i) => para(i + 1)).join(''), 100);
    const after = splitChunks(para(1, 'a longer first paragraph') + Array.from({ length: 39 }, (_, i) => para(i + 2)).join(''), 100);
    const live = carryLive(before, new Set([5]), after);
    const lines = [...live].map((i) => [after[i]!.start, after[i]!.end]);
    expect(lines.some(([s, e]) => s! <= before[5]!.start && e! >= before[5]!.start)).toBe(true);
  });
});

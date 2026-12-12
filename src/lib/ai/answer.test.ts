import { describe, expect, it } from 'vitest';
import { parseAnswer, type Heading } from './answer';

const headings: Heading[] = [
  { text: 'Setup', slug: 'setup' },
  { text: 'Using the editor', slug: 'using-the-editor' },
];
const flat = (blocks: ReturnType<typeof parseAnswer>) => blocks.flatMap((b) => b.segs);

describe('an answer as safe pieces', () => {
  it('turns a Markdown link to a heading into a citation', () => {
    const blocks = parseAnswer('See [Setup](#setup) for details.', headings);
    expect(flat(blocks)).toEqual([{ text: 'See ' }, { text: 'Setup', cite: 'setup' }, { text: ' for details.' }]);
  });

  it('cites a heading by its name when it is quoted or bracketed, in any case', () => {
    expect(flat(parseAnswer('It is under "Using the editor" and “setup” too, also [Setup].', headings)).filter((s) => s.cite).map((s) => s.cite)).toEqual(['using-the-editor', 'setup', 'setup']);
  });

  it('a link to anywhere else is only its words, never a link', () => {
    const segs = flat(parseAnswer('Visit [the site](https://evil.example/x) or [click](javascript:alert(1)) or [missing](#nope).', headings));
    expect(segs.every((s) => !s.cite)).toBe(true);
    expect(segs.map((s) => s.text).join('')).toBe('Visit the site or click or missing.');
  });

  it('keeps raw HTML as text: nothing in it is markup', () => {
    const blocks = parseAnswer('<img src=x onerror="window.pwned=1"> and <script>alert(1)</script>', headings);
    expect(flat(blocks).map((s) => s.text).join('')).toBe('<img src=x onerror="window.pwned=1"> and <script>alert(1)</script>');
  });

  it('reads paragraphs, list items and headings, with bold, italic and code', () => {
    const blocks = parseAnswer('## Answer\n\nFirst **bold** and *soft* and `code`.\nSame paragraph.\n\n- one\n- two\n\n1. first\n2. second', headings);
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'p', 'li', 'li', 'li', 'li']);
    expect(blocks[1]!.segs.filter((s) => s.bold || s.italic || s.code).map((s) => [s.text, !!s.bold, !!s.italic, !!s.code])).toEqual([['bold', true, false, false], ['soft', false, true, false], ['code', false, false, true]]);
    expect(blocks[1]!.segs.map((s) => s.text).join('')).toBe('First bold and soft and code. Same paragraph.');
    expect(blocks[2]!.marker).toBe('•');
    expect(blocks[4]!.marker).toBe('1.');
  });

  it('is fine with nothing, and with text that only looks like syntax', () => {
    expect(parseAnswer('', headings)).toEqual([]);
    expect(flat(parseAnswer('2 * 3 * 4 and [ ] and ](x) and **open', headings)).map((s) => s.text).join('')).toBe('2 * 3 * 4 and [ ] and ](x) and **open');
  });
});

import { describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { formatWhen } from './format';
import { sheetLines } from './sheet';
import Sheet from './parts/Sheet.svelte';

describe('sheetLines', () => {
  it('names each line by what it is, without its marks', () => {
    expect(sheetLines('# Title\n\nSome **bold** and [a link](x.md), `code`.\n\n- one\n- [ ] two\n1. three\n> said\n## Next')).toEqual([
      { kind: 'h1', text: 'Title' },
      { kind: 'gap', text: '' },
      { kind: 'p', text: 'Some bold and a link, code.' },
      { kind: 'gap', text: '' },
      { kind: 'li', text: 'one' },
      { kind: 'li', text: 'two' },
      { kind: 'li', text: 'three' },
      { kind: 'quote', text: 'said' },
      { kind: 'h2', text: 'Next' },
    ]);
  });
  it('leaves out front matter, and keeps snake_case and code as written', () => {
    expect(sheetLines('---\ntitle: x\n---\n\nmy_file_name\n```js\n# not a heading\n```')).toEqual([
      { kind: 'p', text: 'my_file_name' },
      { kind: 'code', text: '# not a heading' },
    ]);
  });
  it('draws tables, callouts and formulas as words', () => {
    expect(sheetLines('| A | **B** |\n|:--|---:|\n| 1 | 2 |\n> [!NOTE]\n> Text\n$$\nx^2\n$$\n$y$ is')).toEqual([
      { kind: 'p', text: 'A\u2003B' },
      { kind: 'p', text: '1\u20032' },
      { kind: 'quote', text: 'Note' },
      { kind: 'quote', text: 'Text' },
      { kind: 'p', text: 'x^2' },
      { kind: 'p', text: 'y is' },
    ]);
  });
  it('reads only the start of a long document', () => {
    expect(sheetLines('word\n'.repeat(1_000_000))).toHaveLength(40);
    expect(sheetLines('x'.repeat(5_000_000))[0]!.text.length).toBeLessThanOrEqual(6000);
  });
  it('an empty document has no lines', () => {
    expect(sheetLines('')).toEqual([]);
    expect(sheetLines('\n\n')).toEqual([]);
  });
});

describe('Sheet', () => {
  it('shows markup as text, and is not read out', () => {
    const { container } = render(Sheet, { text: '<img src=x onerror=alert(1)>' });
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img');
    expect(container.querySelector('.sheet')!.getAttribute('aria-hidden')).toBe('true');
    cleanup();
  });
});

describe('formatWhen', () => {
  const now = new Date(2026, 11, 25, 15, 0).getTime();
  it('today is a time, this year a day and month, before that the year too', () => {
    const at = (y: number, m: number, d: number) => new Date(y, m, d, 9, 30).getTime();
    expect(formatWhen(at(2026, 11, 25), now)).toBe(new Date(at(2026, 11, 25)).toLocaleTimeString(undefined, { timeStyle: 'short' }));
    expect(formatWhen(at(2026, 2, 4), now)).not.toMatch(/2026/);
    expect(formatWhen(at(2024, 2, 4), now)).toMatch(/2024/);
  });
});

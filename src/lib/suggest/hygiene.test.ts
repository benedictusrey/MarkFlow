import { Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { hygieneSource } from './hygiene';
import cases from './trailing-cases.json';
import type { Diagnostic } from './types';

const run = async (text: string, only?: string): Promise<Diagnostic[]> => {
  const doc = Text.of(text.split('\n'));
  const out = await hygieneSource.run(doc, [{ from: 0, to: doc.length }]);
  return only ? out.filter((d) => d.rule === only) : out;
};
const slice = (text: string, d: Diagnostic) => text.slice(d.from, d.to);

const TRAILING = 'hygiene.trailing-spaces';
const flagged = async (text: string) => (await run(text, TRAILING)).map((d) => slice(text, d));

describe('trailing spaces', () => {
  it('flags spaces and tabs at the end of a line, with a safe fix that removes them', async () => {
    const text = 'one   \n\ntwo\n\nthree\t \n';
    const found = await run(text, TRAILING);
    expect(found.map((d) => slice(text, d))).toEqual(['   ', '\t ']);
    expect(found[0]!.kind).toBe('hygiene');
    expect(found[0]!.fixes).toEqual([{ label: 'Remove trailing spaces', safe: true, changes: [{ from: 3, to: 6, insert: '' }] }]);
  });

  describe('a hard line break (two or more spaces, then more of the paragraph) is never flagged', () => {
    it.each([2, 3, 4, 7])('%i spaces', async (n) => {
      expect(await flagged(`line one${' '.repeat(n)}\nline two\n`)).toEqual([]);
    });
    it('in a chain of lines, in a list item, in a quote, and after an inline mark', async () => {
      expect(await flagged('a  \nb   \nc\n')).toEqual([]);
      expect(await flagged('- item one  \n  continues\n')).toEqual([]);
      expect(await flagged('> quoted   \n> goes on\n')).toEqual([]);
      expect(await flagged('**bold**   \nnext\n')).toEqual([]);
    });
  });

  describe('trailing whitespace anywhere else is flagged', () => {
    it('before a blank line, and at the end of the document', async () => {
      expect(await flagged('line one  \n\nnext\n')).toEqual(['  ']);
      expect(await flagged('line one   \n\nnext\n')).toEqual(['   ']);
      expect(await flagged('last line  ')).toEqual(['  ']);
      expect(await flagged('last line   \n')).toEqual(['   ']);
    });
    it('before a block start: heading, list item, fence, quote, rule, table', async () => {
      for (const next of ['# Heading', '## Heading', '- item', '1. item', '```js', '> quote', '---', '***']) {
        expect(await flagged(`text  \n${next}\n`), next).toEqual(['  ']);
      }
    });
    it('on a heading or a rule (they hold no hard break)', async () => {
      expect(await flagged('# Heading  \ntext\n')).toEqual(['  ']);
    });
    it('a single trailing space, or trailing tabs, even before a continuation line', async () => {
      expect(await flagged('one \ntwo\n')).toEqual([' ']);
      expect(await flagged('one\t\ntwo\n')).toEqual(['\t']);
      expect(await flagged('one\t\t\ntwo\n')).toEqual(['\t\t']);
      expect(await flagged('one  \t\ntwo\n')).toEqual(['  \t']);
    });
    it('a line of only spaces', async () => {
      const text = 'a\n   \nb';
      expect(await flagged(text)).toEqual(['   ']);
    });
  });

  describe('code is never flagged', () => {
    it('fenced code, front matter', async () => {
      expect(await flagged('```\ncode   \n```\n')).toEqual([]);
      expect(await flagged('~~~\nx  \t\n~~~\n')).toEqual([]);
      expect(await flagged('---\ntitle: x   \n---\ntext\n')).toEqual([]);
      expect(await flagged('~~~\nx\n~~~\nafter   \n')).toEqual(['   ']);
    });
    it('indented code', async () => {
      expect(await flagged('para\n\n    code   \n    more \t\n\nafter   \n')).toEqual(['   ']);
      expect(await flagged('    code   \n')).toEqual([]);
      expect(await flagged('para\n\n\tcode  \n')).toEqual([]);
    });
    it('but an indented line that continues a paragraph or a list item is text', async () => {
      expect(await flagged('para\n    still para \n')).toEqual([' ']);
      expect(await flagged('- item\n\n    more of the item \n')).toEqual([' ']);
    });
  });

  it('looks only inside the blocks it is given', async () => {
    const text = 'a   \n\nb   \n';
    const doc = Text.of(text.split('\n'));
    const out = await hygieneSource.run(doc, [{ from: 6, to: 10 }]);
    expect(out.map((d) => d.from)).toEqual([7]);
  });
});

describe('syntax GitHub does not render', () => {
  const rule = 'hygiene.non-portable';
  it('flags highlight, superscript and subscript as a hint, with no automatic fix', async () => {
    const text = 'a ==mark== b x^2^ c H~2~O d';
    const found = await run(text, rule);
    expect(found.map((d) => slice(text, d))).toEqual(['==mark==', '^2^', '~2~']);
    expect(found[0]!.message).toBe('Not supported on GitHub: this appears as plain text there.');
    for (const d of found) expect(d.fixes).toEqual([]);
  });
  it('leaves code, math, strikethrough, footnotes and equals signs alone', async () => {
    for (const text of ['`==x==`', '$a^2^$', '~~gone~~', 'see[^1] and [^2]', 'a == b == c', '```\n==x==\n```', 'a = b']) {
      expect(await run(text, rule), text).toEqual([]);
    }
  });
});

// The same table drives the Rust render test (src-tauri/src/render/markdown.rs): whenever the rule flags, the page
// is identical without the whitespace there; whenever the page would change, the rule leaves it alone.

/** Apply the first fix of each diagnostic to the string (the editor does it as one transaction). */
function applyFixes(text: string, found: Diagnostic[]): string {
  const edits = found.flatMap((d) => d.fixes[0]?.changes ?? []).sort((a, b) => b.from - a.from);
  return edits.reduce((out, c) => out.slice(0, c.from) + c.insert + out.slice(c.to), text);
}

describe('only whitespace whose removal keeps the render is flagged', () => {
  it.each(cases)('$name', async (c) => {
    const found = await run(c.text, TRAILING);
    expect(found.length > 0, JSON.stringify(c.text)).toBe(c.flag);
    expect(applyFixes(c.text, found)).toBe(c.flag ? c.stripped : c.text);
  });
});

describe('line endings', () => {
  it('the rule sees what the editor holds: CRLF text is normalised to LF first, and then judged the same', async () => {
    for (const c of cases) {
      const held = c.text.replace(/\n/g, '\r\n').replace(/\r\n?/g, '\n');
      expect((await run(held, TRAILING)).length > 0, c.name).toBe(c.flag);
    }
  });
});

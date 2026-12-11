import { Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { hygieneSource } from './hygiene';
import type { Diagnostic } from './types';

const run = async (text: string, only?: string): Promise<Diagnostic[]> => {
  const doc = Text.of(text.split('\n'));
  const out = await hygieneSource.run(doc, [{ from: 0, to: doc.length }]);
  return only ? out.filter((d) => d.rule === only) : out;
};
const slice = (text: string, d: Diagnostic) => text.slice(d.from, d.to);

describe('trailing spaces', () => {
  it('flags spaces and tabs at the end of a line, with a fix that removes them', async () => {
    const text = 'one   \ntwo\nthree\t \n';
    const found = await run(text, 'hygiene.trailing-spaces');
    expect(found.map((d) => slice(text, d))).toEqual(['   ', '\t ']);
    expect(found[0]!.kind).toBe('hygiene');
    expect(found[0]!.fixes).toEqual([{ label: 'Remove trailing spaces', changes: [{ from: 3, to: 6, insert: '' }] }]);
  });
  it('allows the two spaces that make a hard line break', async () => {
    expect(await run('line one  \nline two\n', 'hygiene.trailing-spaces')).toEqual([]);
    expect((await run('line one  \n\nnext\n', 'hygiene.trailing-spaces')).length).toBe(1);
    expect((await run('line one   \nline two\n', 'hygiene.trailing-spaces')).length).toBe(1);
    expect((await run('last line  ', 'hygiene.trailing-spaces')).length).toBe(1);
  });
  it('flags a line of only spaces', async () => {
    const text = 'a\n   \nb';
    expect((await run(text, 'hygiene.trailing-spaces')).map((d) => slice(text, d))).toEqual(['   ']);
  });
  it('leaves code blocks and front matter alone', async () => {
    expect(await run('```\ncode   \n```\n', 'hygiene.trailing-spaces')).toEqual([]);
    expect(await run('---\ntitle: x   \n---\ntext\n', 'hygiene.trailing-spaces')).toEqual([]);
    expect((await run('~~~\nx\n~~~\nafter   \n', 'hygiene.trailing-spaces')).length).toBe(1);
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
  it('flags highlight, superscript and subscript, with a fix that keeps the text', async () => {
    const text = 'a ==mark== b x^2^ c H~2~O d';
    const found = await run(text, rule);
    expect(found.map((d) => slice(text, d))).toEqual(['==mark==', '^2^', '~2~']);
    expect(found[0]!.message).toBe('Not supported on GitHub: this appears as plain text there.');
    expect(found[0]!.fixes[0]!.changes).toEqual([{ from: 2, to: 10, insert: 'mark' }]);
  });
  it('leaves code, math, strikethrough, footnotes and equals signs alone', async () => {
    for (const text of ['`==x==`', '$a^2^$', '~~gone~~', 'see[^1] and [^2]', 'a == b == c', '```\n==x==\n```', 'a = b']) {
      expect(await run(text, rule), text).toEqual([]);
    }
  });
});

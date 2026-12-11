import { describe, expect, it } from 'vitest';
import { parseFrontMatter, writeFrontMatter } from './frontMatter';

describe('parseFrontMatter', () => {
  it('reads top-level scalar keys as rows', () => {
    const m = parseFrontMatter('---\ntitle: "Hello: world"\ndraft: true\ndate: 2024-05-01\n---\n\nBody\n');
    expect(m.kind).toBe('rows');
    if (m.kind !== 'rows') return;
    expect(m.rows.map((r) => [r.key, r.value])).toEqual([
      ['title', 'Hello: world'],
      ['draft', 'true'],
      ['date', '2024-05-01'],
    ]);
  });

  it('says there is none when the document has no block', () => {
    expect(parseFrontMatter('# Title\n').kind).toBe('none');
    expect(parseFrontMatter('---\ntitle: x\n').kind).toBe('none');
  });

  it('refuses nested structures, lists and TOML: they stay read-only', () => {
    for (const text of ['---\ntags:\n  - a\n  - b\n---\n', '---\nauthor:\n  name: Ben\n---\n', '---\ntags: [a, b]\n---\n', '---\n# note\na: b\n---\n', '---\na: b\na: c\n---\n']) {
      const m = parseFrontMatter(text);
      expect(m.kind, text).toBe('raw');
    }
    const toml = parseFrontMatter('+++\ntitle = "x"\n+++\n');
    expect(toml).toMatchObject({ kind: 'raw' });
    if (toml.kind === 'raw') expect(toml.raw).toContain('title = "x"');
  });
});

describe('writeFrontMatter', () => {
  const rows = (text: string) => {
    const m = parseFrontMatter(text);
    if (m.kind !== 'rows') throw new Error('not rows');
    return m.rows;
  };

  it('keeps untouched lines exactly and rewrites only what changed', () => {
    const text = '---\ntitle: "Quoted"\ndraft: true\n---\n\nBody\n';
    const r = rows(text);
    expect(writeFrontMatter(text, r)).toBe(text);
    r[1]!.value = 'false';
    expect(writeFrontMatter(text, r)).toBe('---\ntitle: "Quoted"\ndraft: false\n---\n\nBody\n');
  });

  it('adds, edits and removes rows, quoting what needs it', () => {
    const text = '---\ntitle: One\n---\nBody\n';
    const r = rows(text);
    r[0]!.value = 'Two: the sequel';
    r.push({ key: 'tags', value: '#draft' });
    expect(writeFrontMatter(text, r)).toBe('---\ntitle: "Two: the sequel"\ntags: "#draft"\n---\nBody\n');
    expect(writeFrontMatter(text, [])).toBe('Body\n');
  });

  it('adds a block at the top of a document that has none', () => {
    expect(writeFrontMatter('# Hi\n', [{ key: 'title', value: 'Hi' }])).toBe('---\ntitle: Hi\n---\n\n# Hi\n');
    expect(writeFrontMatter('', [{ key: 'a', value: 'b' }])).toBe('---\na: b\n---\n');
  });

  it('never rewrites a block it could not read as rows', () => {
    const text = '---\ntags:\n  - a\n---\nBody\n';
    expect(() => writeFrontMatter(text, [{ key: 'x', value: 'y' }])).toThrow();
  });
});

import { describe, expect, it } from 'vitest';
import { KEY_NAME, parseFrontMatter, writeFrontMatter } from './frontMatter';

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
    for (const text of ['---\ntags:\n  - a\n  - b\n---\n', '---\nauthor:\n  name: Ben\n---\n', '---\ntags: [a, b]\n---\n', '---\na: b\na: c\n---\n']) {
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

  it('keeps comment and blank lines where they are when a row changes', () => {
    const text = '---\n# the title\ntitle: One\n\n# flag\ndraft: true\n---\nBody\n';
    const r = rows(text);
    expect(r.filter((x) => !x.fixed).map((x) => x.key)).toEqual(['title', 'draft']);
    expect(writeFrontMatter(text, r)).toBe(text);
    r.find((x) => x.key === 'title')!.value = 'Two';
    expect(writeFrontMatter(text, r)).toBe('---\n# the title\ntitle: Two\n\n# flag\ndraft: true\n---\nBody\n');
    r.push({ key: 'tags', value: 'a' });
    expect(writeFrontMatter(text, r)).toBe('---\n# the title\ntitle: Two\n\n# flag\ndraft: true\ntags: a\n---\nBody\n');
  });

  it('keeps a quoted value quoted, and quotes a value that would change type', () => {
    const text = '---\nid: "123"\nname: \'x\'\nflag: true\nplain: abc\n---\n';
    const r = rows(text);
    r[0]!.value = '456';
    r[1]!.value = "it's";
    r[2]!.value = 'false';
    r[3]!.value = 'yes';
    expect(writeFrontMatter(text, r)).toBe('---\nid: "456"\nname: \'it\'\'s\'\nflag: false\nplain: "yes"\n---\n');
    for (const v of ['123', 'null', '~', 'On', '2024-05-01', '1.5', '1e3']) {
      expect(writeFrontMatter('---\na: b\n---\n', [{ key: 'a', value: v, original: 'b', raw: 'a: b' }])).toBe(`---\na: "${v}"\n---\n`);
    }
  });

  it('a cleared string value is written as an empty string, not null', () => {
    const text = '---\na: x\nb: "y"\nc:\n---\n';
    const r = rows(text);
    r[0]!.value = '';
    r[1]!.value = '';
    expect(writeFrontMatter(text, r)).toBe('---\na: ""\nb: ""\nc:\n---\n');
    expect(writeFrontMatter('---\n---\n', [{ key: 'k', value: '' }])).toBe('---\nk: ""\n---\n');
  });

  it('reads and adds keys with letters from any language', () => {
    const text = '---\ntítulo: Hola\n作者: 李\n---\n';
    expect(rows(text).map((x) => x.key)).toEqual(['título', '作者']);
    expect(KEY_NAME.test('naïve key')).toBe(true);
    expect(KEY_NAME.test('#bad')).toBe(false);
  });

  it('never rewrites a block it could not read as rows', () => {
    const text = '---\ntags:\n  - a\n---\nBody\n';
    expect(() => writeFrontMatter(text, [{ key: 'x', value: 'y' }])).toThrow();
  });
});

import { describe, expect, it } from 'vitest';
import { make } from '../editorTestUtil';
import { createSlugger, headingsOfState } from './headings';
import { frontMatterRange, triggerAt, type Trigger } from './trigger';

/** The trigger at the caret (`|`) of `spec`. */
function at(spec: string, explicit = false): Trigger | null {
  const state = make(spec);
  return triggerAt(state, state.selection.main.head, explicit);
}

describe('what opens a completion', () => {
  it('never opens on plain prose', () => {
    for (const s of ['Hello world|', 'Plain prose, with: a colon and (parentheses) and [x] brackets. |', 'a | b', 'Time is 10:30|', 'Visit us at 5pm|', '# Heading|', '> quote|', '- item|']) {
      expect(at(s), s).toBeNull();
    }
  });

  it('opens a language list after a fence that starts a block, once a letter is typed', () => {
    expect(at('```py|')).toMatchObject({ kind: 'language', typed: 'py', from: 3 });
    expect(at('~~~ru|')).toMatchObject({ kind: 'language', typed: 'ru' });
    expect(at('text\n\n```|')).toBeNull();
    expect(at('```|', true)).toMatchObject({ kind: 'language', typed: '' });
    // A fence that closes a block is not a start.
    expect(at('```js\ncode\n```py|')).toBeNull();
    expect(at('```js\ncode\n```|', true)).toBeNull();
  });

  it('opens paths after "](" and keeps the folder part apart from what is typed', () => {
    expect(at('[x](./|')).toMatchObject({ kind: 'path', dir: './', typed: '' });
    expect(at('[x](|')).toMatchObject({ kind: 'path', dir: '', typed: '' });
    expect(at('[x](../notes/fo|')).toMatchObject({ kind: 'path', dir: '../notes/', typed: 'fo' });
    expect(at('[x](<my notes/fo|')).toMatchObject({ kind: 'path', dir: 'my notes/', typed: 'fo' });
    expect(at('[x](my%20notes/|')).toMatchObject({ kind: 'path', dir: 'my notes/' });
    expect(at('![alt](|')).toMatchObject({ kind: 'path', image: true });
    expect(at('[x](a.md|')).toMatchObject({ image: false });
    // Not a file path: an address, or something with no link behind it.
    expect(at('[x](https://exa|')).toBeNull();
    expect(at('[x](mailto:a@b.c|')).toBeNull();
    expect(at('[x](/abs|')).toBeNull();
    expect(at('[x](C:/abs|')).toBeNull();
    expect(at('(./|')).toBeNull();
  });

  it('opens anchors after "#" in a link, for this document or another file', () => {
    expect(at('[x](#|')).toMatchObject({ kind: 'anchor', file: '', typed: '' });
    expect(at('[x](#int|')).toMatchObject({ kind: 'anchor', file: '', typed: 'int' });
    expect(at('[x](other.md#se|')).toMatchObject({ kind: 'anchor', file: 'other.md', typed: 'se' });
    expect(at('[](#|')).toMatchObject({ kind: 'anchor' });
    expect(at('![x](#|')).toBeNull();
  });

  it('opens headings and files after "[" and some text, and images after "!["', () => {
    expect(at('see [intro|')).toMatchObject({ kind: 'linkText', typed: 'intro' });
    expect(at('see [|')).toBeNull();
    expect(at('see [|', true)).toMatchObject({ kind: 'linkText' });
    expect(at('![sun|')).toMatchObject({ kind: 'imageAlt', typed: 'sun' });
    expect(at('![|')).toMatchObject({ kind: 'imageAlt', typed: '' });
    // Task boxes, footnotes, wiki links and an existing link's label are left alone.
    expect(at('- [x|')).toBeNull();
    expect(at('- [ |')).toBeNull();
    expect(at('text[^1|')).toBeNull();
    expect(at('[[wiki|')).toBeNull();
    expect(at('edit [la|bel](x.md)')).toBeNull();
  });

  it('opens emoji after ":" and two letters, not after a word character, and not in code, links, math or front matter', () => {
    expect(at('Nice :sm|')).toMatchObject({ kind: 'emoji', typed: 'sm', from: 5 });
    expect(at(':ta|')).toMatchObject({ kind: 'emoji' });
    expect(at('(:ta|')).toMatchObject({ kind: 'emoji' });
    expect(at('Nice :s|')).toBeNull();
    expect(at('Note:sm|')).toBeNull();
    expect(at('10:30am|')).toBeNull();
    expect(at('http://example.com/a:sm|')).toBeNull();
    expect(at('see https://example.com :sm|')).toMatchObject({ kind: 'emoji' });
    expect(at('see www.example.com/:sm|')).toBeNull();
    expect(at('a `code :sm|')).toBeNull();
    expect(at('a `code` :sm|')).toMatchObject({ kind: 'emoji' });
    expect(at('```\n:sm|\n```')).toBeNull();
    expect(at('    :sm|')).toBeNull();
    expect(at('[a](http://x/:sm|)')).toBeNull();
    expect(at('<http://x.org/:sm|>')).toBeNull();
    expect(at('math $a :sm|$')).toBeNull();
    expect(at('$$\nx :sm|\n$$')).toBeNull();
    expect(at('---\ntitle: :sm|\n---\n')).toBeNull();
  });

  it('opens front matter keys only inside a closed front matter block, at the start of a line', () => {
    expect(at('---\nti|\n---\n\nbody')).toMatchObject({ kind: 'key', typed: 'ti' });
    expect(at('---\ntitle: x\nda|\n---\n')).toMatchObject({ kind: 'key', typed: 'da', from: 13 });
    expect(at('---\n  ti|\n---\n')).toBeNull();
    expect(at('---\ntitle: ti|\n---\n')).toBeNull();
    expect(at('---\n- ti|\n---\n')).toBeNull();
    expect(at('---\ntitle: x\n---\nti|')).toBeNull();
    expect(at('---\nti|\n')).toBeNull();
    expect(at('text\n\n---\nti|\n---\n')).toBeNull();
    expect(at('---\n|\n---\n', true)).toMatchObject({ kind: 'key', typed: '' });
    expect(at('---\n|\n---\n')).toBeNull();
  });

  it('knows where the front matter is', () => {
    const range = (s: string) => frontMatterRange(make(s).doc);
    expect(range('---\na: 1\n---\nbody')).toEqual({ from: 0, to: 12 });
    expect(range('---\na: 1\n...\nbody')).toEqual({ from: 0, to: 12 });
    expect(range('---\na: 1\nno end')).toBeNull();
    expect(range('text\n---\na: 1\n---\n')).toBeNull();
  });
});

describe('heading slugs', () => {
  it('match the preview for duplicates, punctuation and inline marks', () => {
    // The same text and answers as the renderer's own test (render/markdown.rs).
    const state = make('# Intro\n\n## Intro\n\n### Intro\n\n# Hello, World!\n\n## `code` & *em*\n');
    expect(headingsOfState(state).map((h) => h.slug)).toEqual(['intro', 'intro-1', 'intro-2', 'hello-world', 'code--em']);
    expect(headingsOfState(state).map((h) => [h.level, h.text])).toEqual([[1, 'Intro'], [2, 'Intro'], [3, 'Intro'], [1, 'Hello, World!'], [2, 'code & em']]);
  });

  it('read setext headings, links and closing marks, and skip code and front matter', () => {
    const state = make('---\ntitle: T\n---\n\nSetext one\n==========\n\n## A [link](http://x.org) here ##\n\n```\n# not a heading\n```\n\n### Über uns\n');
    expect(headingsOfState(state).map((h) => [h.text, h.slug])).toEqual([
      ['Setext one', 'setext-one'],
      ['A link here', 'a-link-here'],
      ['Über uns', 'über-uns'],
    ]);
  });

  it('numbers a repeated slug the way GitHub does', () => {
    const slug = createSlugger();
    expect([slug('A'), slug('A'), slug('A'), slug('a-1')]).toEqual(['a', 'a-1', 'a-2', 'a-1-1']);
  });
});

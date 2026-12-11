import { undo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { history } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { currentHeading, extractHeadings, moveHeading, moveStep, sectionEnd } from './outline';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

const make = (doc: string) => new EditorView({ state: EditorState.create({ doc, extensions: [history(), markdown({ base: markdownLanguage })] }) });
const DOC = '# Top\n\nintro\n\n## A\n\na body\n\n### A1\n\nsub\n\n## B\n\nb body\n\n### B1\n\nb sub\n\n## C\n\nc body\n';

describe('outline headings', () => {
  it('reads ATX and setext headings from the syntax tree, not code or front matter', () => {
    const v = make('---\n# yaml comment\n---\n# One\n\n```\n# code\n```\n\nTwo\n---\n\n###### Six ##\n');
    const hs = extractHeadings(v.state);
    expect(hs.map((h) => [h.level, h.text, h.line])).toEqual([[1, 'One', 4], [2, 'Two', 10], [6, 'Six', 13]]);
  });

  it('sections run to the next heading of the same or higher level', () => {
    const v = make(DOC);
    const hs = extractHeadings(v.state);
    const text = (i: number) => DOC.slice(hs[i]!.from, sectionEnd(hs, i, DOC.length));
    expect(text(1)).toBe('## A\n\na body\n\n### A1\n\nsub\n\n');
    expect(text(0)).toBe(DOC);
    expect(text(5)).toBe('## C\n\nc body\n');
  });

  it('finds the section the caret is in', () => {
    const hs = extractHeadings(make(DOC).state);
    expect(currentHeading(hs, DOC.indexOf('sub'))).toBe(2);
    expect(currentHeading(hs, 0)).toBe(0);
    expect(currentHeading([], 3)).toBe(-1);
    expect(currentHeading(hs, DOC.indexOf('## B'))).toBe(3);
  });
});

describe('moving a section', () => {
  it('dragging H2 "B" above H2 "A" takes its subsections along', () => {
    const v = make(DOC);
    const hs = extractHeadings(v.state);
    expect(moveHeading(v, 3, { before: 1 })).toBe(true);
    expect(v.state.doc.toString()).toBe('# Top\n\nintro\n\n## B\n\nb body\n\n### B1\n\nb sub\n\n## A\n\na body\n\n### A1\n\nsub\n\n## C\n\nc body\n');
    expect(hs).toHaveLength(6);
  });

  it('is one undo step', () => {
    const v = make(DOC);
    moveHeading(v, 3, { before: 1 });
    undo(v);
    expect(v.state.doc.toString()).toBe(DOC);
  });

  it('moves after a section, to the end, and the last section up, keeping the end of the file', () => {
    const v = make('# A\na\n# B\nb');
    expect(moveHeading(v, 0, { after: 1 })).toBe(true);
    expect(v.state.doc.toString()).toBe('# B\nb\n# A\na');
    expect(moveHeading(v, 1, { before: 0 })).toBe(true);
    expect(v.state.doc.toString()).toBe('# A\na\n# B\nb');
  });

  it('refuses to drop a section into itself or where it already is', () => {
    const v = make(DOC);
    expect(moveHeading(v, 1, { before: 2 })).toBe(false);
    expect(moveHeading(v, 1, { after: 2 })).toBe(false);
    expect(moveHeading(v, 1, { before: 1 })).toBe(false);
    expect(moveHeading(v, 1, { after: 1 })).toBe(false);
    expect(moveHeading(v, 1, { before: 3 })).toBe(false);
    expect(v.state.doc.toString()).toBe(DOC);
  });

  it('Alt+Shift+Up and Down swap with the neighbouring section of the same level', () => {
    const v = make(DOC);
    const hs = extractHeadings(v.state);
    expect(moveStep(v, 3, 'up')).toBe(true);
    expect(extractHeadings(v.state).map((h) => h.text)).toEqual(['Top', 'B', 'B1', 'A', 'A1', 'C']);
    expect(moveStep(v, 1, 'down')).toBe(true);
    expect(extractHeadings(v.state).map((h) => h.text)).toEqual(['Top', 'A', 'A1', 'B', 'B1', 'C']);
    // The first child cannot step over its parent; the last section cannot go down.
    expect(moveStep(v, 1, 'up')).toBe(false);
    expect(moveStep(v, 5, 'down')).toBe(false);
    expect(hs).toHaveLength(6);
  });

  it('keeps one blank line between sections when the last one goes up and the first one down', () => {
    // Last section, which has no blank line before the end of file, moves to the top.
    const v = make('## A\n\na\n\n## B\n\nb\n');
    expect(moveHeading(v, 1, { before: 0 })).toBe(true);
    expect(v.state.doc.toString()).toBe('## B\n\nb\n\n## A\n\na\n');
    // And the first goes down again.
    expect(moveHeading(v, 0, { after: 1 })).toBe(true);
    expect(v.state.doc.toString()).toBe('## A\n\na\n\n## B\n\nb\n');
  });

  it('never leaves two headings touching in a document that separates them, and not when the end has no newline', () => {
    const v = make('Intro\n\n## A\na\n\n\n## B\nb');
    expect(moveHeading(v, 1, { before: 0 })).toBe(true);
    expect(v.state.doc.toString()).toBe('Intro\n\n## B\nb\n\n## A\na');
  });

  it('lists a heading inside a quote or a list but does not move it or let it be a target', () => {
    const v = make('# A\n\n> ## Quoted\n> text\n\n# B\n\nb\n');
    const hs = extractHeadings(v.state);
    expect(hs.map((h) => [h.text, h.movable])).toEqual([['A', true], ['Quoted', false], ['B', true]]);
    expect(moveHeading(v, 1, { before: 0 })).toBe(false);
    expect(moveHeading(v, 0, { after: 1 })).toBe(false);
    // The quote belongs to A's section: it travels with it.
    expect(moveHeading(v, 0, { after: 2 })).toBe(true);
    expect(v.state.doc.toString()).toBe('# B\n\nb\n\n# A\n\n> ## Quoted\n> text\n');
    expect(moveStep(v, 1, 'up')).toBe(true);
  });
});

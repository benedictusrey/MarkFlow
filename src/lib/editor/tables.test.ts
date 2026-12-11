import { describe, expect, it } from 'vitest';
import { exec, make, show } from './editorTestUtil';
import { displayWidth, formatTable, insertTable, tableNext, tablePrev } from './tables';

type Cmd = Parameters<typeof exec>[1];
const text = (spec: string, cmd: Cmd) => exec(make(spec), cmd).state.doc.toString();
const shown = (spec: string, cmd: Cmd) => show(exec(make(spec), cmd).state, '‸');

describe('displayWidth', () => {
  it('counts wide characters as two columns and combining marks as none', () => {
    expect(displayWidth('abc')).toBe(3);
    expect(displayWidth('日本語')).toBe(6);
    expect(displayWidth('a😀')).toBe(3);
    expect(displayWidth('e\u0301')).toBe(1);
  });
});

describe('insertTable', () => {
  it('inserts a header, an alignment row and empty body rows (rows counts the header)', () => {
    expect(text('|', insertTable(3, 2))).toBe(
      ['| Column 1 | Column 2 |', '| -------- | -------- |', '|          |          |', '|          |          |'].join('\n'),
    );
  });
  it('starts on its own paragraph', () => {
    expect(text('intro|', insertTable(2, 1))).toBe('intro\n\n| Column 1 |\n| -------- |\n|          |');
  });
  it('puts the caret in the first body cell', () => {
    const s = exec(make('|'), insertTable(2, 2)).state;
    expect(s.selection.main.from).toBe(s.doc.line(3).from + 2);
  });
  it('is one transaction', () => {
    expect(exec(make('|'), insertTable(3, 3)).transactions).toBe(1);
  });
});

describe('formatTable', () => {
  it('aligns the pipes', () => {
    expect(text('|a|bb|\n|-|-|\n|ccc|d|‸', formatTable)).toBe('| a   | bb  |\n| --- | --- |\n| ccc | d   |');
  });
  it('respects alignment markers', () => {
    const out = text('| a | b | c | d |\n|:--|:-:|--:|---|\n| 1 | 2 | 3 | 4 |\n| long | long | long | long |‸', formatTable);
    expect(out.split('\n')).toEqual([
      '| a    |  b   |    c | d    |',
      '| :--- | :--: | ---: | ---- |',
      '| 1    |  2   |    3 | 4    |',
      '| long | long | long | long |',
    ]);
  });
  it('measures wide characters by display width', () => {
    const out = text('| 名前 | x |\n| - | - |\n| a | 日本語 |‸', formatTable).split('\n');
    expect(out).toEqual(['| 名前 | x      |', '| ---- | ------ |', '| a    | 日本語 |']);
    expect(new Set(out.map(displayWidth)).size).toBe(1);
  });
  it('fills short rows and keeps escaped pipes in a cell', () => {
    const out = text('| a | b |\n| - | - |\n| x \\| y |‸', formatTable).split('\n');
    expect(out[2]).toBe('| x \\| y |     |');
  });
  it('declines outside a table', () => {
    expect(exec(make('just text|'), formatTable).ok).toBe(false);
    expect(exec(make('| a |\n\ntext‸'), formatTable).ok).toBe(false);
  });
  it('keeps the caret in its cell', () => {
    expect(shown('|a|b|\n|-|-|\n|c‸c|d|', formatTable)).toBe('| a   | b   |\n| --- | --- |\n| c‸c  | d   |');
  });
  it('is one transaction', () => {
    expect(exec(make('| a |\n| - |\n| b |‸'), formatTable).transactions).toBe(1);
  });
});

describe('rows wider than the header', () => {
  const src = '| a | b | c |\n| - | - | - |\n| 1 | 2 | 3 | 4 |‸';
  it('keeps every cell and widens the table when formatting', () => {
    expect(text(src, formatTable).split('\n')).toEqual(['| a   | b   | c   |     |', '| --- | --- | --- | --- |', '| 1   | 2   | 3   | 4   |']);
  });
  it('keeps every cell when moving between cells', () => {
    const out = text('| a | b | c |\n| - | - | - |\n| 1 | 2 | 3 | 4 |\n| x | y | z |‸', tableNext).split('\n');
    expect(out[2]).toBe('| 1   | 2   | 3   | 4   |');
    expect(out.length).toBe(4);
  });
  it('ignores pipe lines inside a fenced code block', () => {
    expect(exec(make('```\n| a | b |\n| - | - |\n| c‸ | d |\n```'), formatTable).ok).toBe(false);
  });
  it('splits at a pipe that follows an escaped backslash', () => {
    const out = text('| a | b |\n| - | - |\n| x \\\\| y‸ |', formatTable).split('\n');
    expect(out[2]).toBe('| x \\\\ | y   |');
  });
});

describe('Tab and Shift-Tab in tables', () => {
  it('moves to the next cell and selects its content', () => {
    expect(shown('| ‸a | bb |\n| - | - |\n| c | d |', tableNext)).toContain('«bb»');
  });
  it('moves to the first cell of the next row', () => {
    expect(shown('| a | b‸ |\n| - | - |\n| cc | d |', tableNext)).toContain('«cc»');
  });
  it('skips the alignment row', () => {
    expect(shown('| a | b‸ |\n| - | - |\n| x | y |', tableNext)).toContain('«x»');
  });
  it('adds a row at the last cell', () => {
    const s = exec(make('| a | b |\n| - | - |\n| c | d‸ |'), tableNext).state;
    expect(s.doc.lines).toBe(4);
    expect(s.doc.line(4).text).toMatch(/^\| {5}\| {5}\|$/);
    expect(s.selection.main.empty).toBe(true);
    expect(s.selection.main.from).toBe(s.doc.line(4).from + 2);
  });
  it('moves back with Shift-Tab and stays put at the first cell', () => {
    expect(shown('| a | b |\n| - | - |\n| ‸c | d |', tablePrev)).toContain('«b»');
    const first = exec(make('| ‸a | b |\n| - | - |\n| c | d |'), tablePrev);
    expect(first.ok).toBe(true);
  });
  it('declines outside a table', () => {
    expect(exec(make('plain|'), tableNext).ok).toBe(false);
    expect(exec(make('- a|'), tablePrev).ok).toBe(false);
  });
});

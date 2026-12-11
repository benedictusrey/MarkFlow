import { describe, expect, it } from 'vitest';
import { exec, make, show } from './editorTestUtil';
import {
  alignColumn,
  deleteColumn,
  deleteRow,
  deleteTable,
  displayWidth,
  formatTable,
  insertColumn,
  insertRow,
  insertTable,
  insertTableRows,
  sortColumn,
  tableCsv,
  tableNext,
  tablePrev,
} from './tables';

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

describe('table commands for the Table tab', () => {
  const T = '| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |';
  const lines = (spec: string, cmd: Cmd) => text(spec, cmd).split('\n');

  it('inserts a row below or above the caret row, with the caret in it', () => {
    expect(lines(T.replace('| 1 |', '| ‸1 |'), insertRow('below'))).toEqual([
      '| a   | b   |', '| --- | --- |', '| 1   | 2   |', '|     |     |', '| 3   | 4   |',
    ]);
    const s = exec(make(T.replace('| 3 |', '| ‸3 |')), insertRow('above')).state;
    expect(s.doc.line(4).text).toBe('|     |     |');
    expect(s.selection.main.from).toBe(s.doc.line(4).from + 2);
  });
  it('puts a row below the header from the header, and declines above it', () => {
    expect(lines(T.replace('| a |', '| ‸a |'), insertRow('below'))[2]).toBe('|     |     |');
    expect(exec(make(T.replace('| a |', '| ‸a |')), insertRow('above')).ok).toBe(false);
  });
  it('inserts a column to the left or right of the caret column', () => {
    expect(lines(T.replace('| 1 |', '| ‸1 |'), insertColumn('right'))).toEqual([
      '| a   |     | b   |', '| --- | --- | --- |', '| 1   |     | 2   |', '| 3   |     | 4   |',
    ]);
    expect(lines(T.replace('| 2 |', '| ‸2 |'), insertColumn('left'))[0]).toBe('| a   |     | b   |');
  });
  it('deletes the row or the column at the caret, but not the header row or the last column', () => {
    expect(lines(T.replace('| 1 |', '| ‸1 |'), deleteRow)).toEqual(['| a   | b   |', '| --- | --- |', '| 3   | 4   |']);
    expect(lines(T.replace('| 2 |', '| ‸2 |'), deleteColumn)).toEqual(['| a   |', '| --- |', '| 1   |', '| 3   |']);
    expect(exec(make(T.replace('| a |', '| ‸a |')), deleteRow).ok).toBe(false);
    expect(exec(make('| a |\n| - |\n| ‸1 |'), deleteColumn).ok).toBe(false);
  });
  it('deletes the whole table and the blank line after it', () => {
    expect(text('before\n\n' + T.replace('| 1 |', '| ‸1 |') + '\n\nafter', deleteTable)).toBe('before\n\nafter');
  });
  it('aligns the column at the caret', () => {
    expect(lines(T.replace('| 2 |', '| ‸2 |'), alignColumn('right'))).toEqual(['| a   |   b |', '| --- | --: |', '| 1   |   2 |', '| 3   |   4 |']);
    expect(lines(T.replace('| 1 |', '| ‸1 |'), alignColumn('center'))[1]).toBe('| :-: | --- |');
    expect(lines('| a | b |\n| :- | -: |\n| 1‸ | 2 |', alignColumn('none'))[1]).toBe('| --- | --: |');
  });
  it('sorts the body rows by the column at the caret, numbers as numbers', () => {
    const N = '| n | w |\n| - | - |\n| 10 | b |\n| 9 | C |\n| 2 | a |';
    const rows = (src: string, cmd: Cmd) => lines(src, cmd).slice(2).map((l) => l.split('|')[1]!.trim());
    expect(rows(N.replace('| 10 |', '| ‸10 |'), sortColumn('asc'))).toEqual(['2', '9', '10']);
    expect(rows(N.replace('| 10 |', '| ‸10 |'), sortColumn('desc'))).toEqual(['10', '9', '2']);
    const byWord = lines(N.replace('| b |', '| ‸b |'), sortColumn('asc')).slice(2).map((l) => l.split('|')[2]!.trim());
    expect(byWord).toEqual(['a', 'b', 'C']);
  });
  it('turns the table into CSV', () => {
    expect(tableCsv(make('| a | b |\n| - | - |\n| x, y | "q" |‸'))).toBe('a,b\n"x, y","""q"""');
    expect(tableCsv(make('plain‸'))).toBeNull();
  });
  it('inserts rows read from CSV as a table', () => {
    expect(text('|', insertTableRows([['n', 'v'], ['1', 'x, y']]))).toBe('| n   | v    |\n| --- | ---- |\n| 1   | x, y |');
    expect(exec(make('|'), insertTableRows([])).ok).toBe(false);
  });
  it('every one is a single transaction', () => {
    for (const cmd of [insertRow('below'), insertColumn('left'), deleteRow, deleteColumn, alignColumn('left'), sortColumn('asc')]) {
      expect(exec(make('| a | b |\n| - | - |\n| 1 | 2 |\n| ‸3 | 4 |'), cmd).transactions).toBe(1);
    }
  });
});

describe('sort compares numbers only in a column of plain decimals', () => {
  const sorted = (cells: string[]) => {
    const rows = cells.map((c, i) => `| ${i === 0 ? '‸' : ''}${c} |`).join('\n');
    const out = exec(make(`| h |\n| - |\n${rows}`), sortColumn('asc')).state.doc.toString();
    return out.split('\n').slice(2).map((l) => l.replace(/^\| | \|$/g, '').trim());
  };
  it('sorts 2, 10, 1,000 as numbers', () => {
    expect(sorted(['10', '2', '1,000'])).toEqual(['2', '10', '1,000']);
  });
  it('sorts the whole column as words when one cell is not a decimal (no 1e3 or 0x10 surprises)', () => {
    expect(sorted(['10', '9', '1e3', '0x10'])).toEqual(['0x10', '1e3', '9', '10']);
  });
});

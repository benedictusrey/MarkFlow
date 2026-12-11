import { describe, expect, it } from 'vitest';
import { parseDelimited, rowsToTable, tableToCsv } from './csv';

describe('parseDelimited', () => {
  it('reads comma separated rows', () => {
    expect(parseDelimited('a,b\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
  it('keeps commas, doubled quotes and line breaks inside quoted fields', () => {
    expect(parseDelimited('name,note\n"Smith, J","said ""hi"""\n"two\nlines",x')).toEqual([
      ['name', 'note'],
      ['Smith, J', 'said "hi"'],
      ['two\nlines', 'x'],
    ]);
  });
  it('detects tab separated data (a spreadsheet copy), also with commas in the cells', () => {
    expect(parseDelimited('a\tb, c\n1\t2')).toEqual([
      ['a', 'b, c'],
      ['1', '2'],
    ]);
  });
  it('detects semicolons, handles CRLF and ignores blank trailing lines', () => {
    expect(parseDelimited('a;b\r\n1;2\r\n\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
  it('is empty for blank input', () => {
    expect(parseDelimited('  \n')).toEqual([]);
  });
});

describe('rowsToTable', () => {
  it('writes an aligned GFM table with the first row as the header', () => {
    expect(rowsToTable([['name', 'n'], ['Smith, J', '1']])).toBe('| name     | n   |\n| -------- | --- |\n| Smith, J | 1   |');
  });
  it('escapes pipes, turns line breaks into <br> and pads short rows', () => {
    const out = rowsToTable([['a', 'b'], ['x|y', 'p\nq'], ['z']]).split('\n');
    expect(out[2]).toBe('| x\\|y | p<br>q |');
    expect(out[3]).toBe('| z    |        |');
  });
});

describe('tableToCsv', () => {
  it('quotes the fields that need it', () => {
    expect(tableToCsv([['a', 'b,c'], ['say "x"', '1']])).toBe('a,"b,c"\n"say ""x""",1');
  });
});

// GFM tables: insert, format (aligned pipes) and Tab / Shift-Tab between cells. Pure StateCommands.
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState, type StateCommand } from '@codemirror/state';
import { t } from '../i18n/t';

type Align = 'none' | 'left' | 'center' | 'right';

/** Columns a character takes on screen: 2 for East Asian wide characters and emoji, 0 for combining marks. */
function charWidth(cp: number): number {
  if (
    cp === 0x200d ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x300 && cp <= 0x36f) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xe0100 && cp <= 0xe01ef)
  )
    return 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f680 && cp <= 0x1f6ff) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x1fa70 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  )
    return 2;
  return 1;
}

export function displayWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += charWidth(ch.codePointAt(0)!);
  return w;
}

interface Cell {
  text: string;
  /** Offsets in the line of the trimmed text (an empty cell: where it would start). */
  from: number;
  to: number;
  /** Offsets of the raw cell between its pipes. */
  rawFrom: number;
  rawTo: number;
}

/** Split a table row at its unescaped pipes. The leading and trailing pipe are optional. */
function splitRow(line: string): Cell[] {
  const pipes: number[] = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === '|') pipes.push(i);
  }
  const bounds: Array<[number, number]> = [];
  let start = 0;
  for (const p of pipes) {
    bounds.push([start, p]);
    start = p + 1;
  }
  bounds.push([start, line.length]);
  if (pipes.length && !line.slice(0, pipes[0]).trim()) bounds.shift();
  if (pipes.length && !line.slice(pipes[pipes.length - 1]! + 1).trim()) bounds.pop();
  return bounds.map(([a, b]) => {
    const raw = line.slice(a, b);
    const lead = raw.length - raw.trimStart().length;
    const text = raw.trim();
    const from = text ? a + lead : Math.min(a + 1, b);
    return { text, from, to: from + text.length, rawFrom: a, rawTo: b };
  });
}

const DELIMITER_CELL = /^:?-+:?$/;
function alignOf(cell: string): Align {
  const l = cell.startsWith(':');
  const r = cell.endsWith(':');
  return l && r ? 'center' : l ? 'left' : r ? 'right' : 'none';
}

const isRowLine = (text: string) => text.includes('|') && text.trim() !== '';
function delimiterAligns(text: string): Align[] | null {
  if (!isRowLine(text)) return null;
  const cells = splitRow(text);
  if (cells.length === 0 || !cells.every((c) => DELIMITER_CELL.test(c.text))) return null;
  return cells.map((c) => alignOf(c.text));
}

interface TableModel {
  /** Document range of the table lines. */
  from: number;
  to: number;
  indent: string;
  align: Align[];
  /** rows[0] is the header. */
  rows: string[][];
  /** Where the caret is: a row of `rows`, -1 for the alignment row. */
  row: number;
  col: number;
  offset: number;
}

/** Is `pos` inside a fenced or indented code block? A pipe there is code, not a table. */
function inCode(state: EditorState, pos: number): boolean {
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, pos + 1), 50);
  let node = tree?.resolveInner(pos, 1) ?? null;
  while (node) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') return true;
    node = node.parent;
  }
  return false;
}

/** The table the position is in: a header row, an alignment row and the rows below, each holding a pipe. */
function findTable(state: EditorState, pos: number): TableModel | null {
  const { doc } = state;
  const cur = doc.lineAt(pos);
  const rowAt = (n: number) => isRowLine(doc.line(n).text) && !inCode(state, doc.line(n).from);
  if (!rowAt(cur.number)) return null;
  let start = cur.number;
  while (start > 1 && rowAt(start - 1)) start--;
  let end = cur.number;
  while (end < doc.lines && rowAt(end + 1)) end++;
  for (let d = start + 1; d <= end; d++) {
    const align = delimiterAligns(doc.line(d).text);
    if (!align || d - 1 > cur.number) continue;
    const header = splitRow(doc.line(d - 1).text);
    if (header.length !== align.length) continue;
    const raw: string[][] = [];
    for (let l = d - 1; l <= end; l++) if (l !== d) raw.push(splitRow(doc.line(l).text).map((c) => c.text));
    // Never drop a cell: a row wider than the header widens the whole table.
    const n = Math.max(align.length, ...raw.map((r) => r.length));
    while (align.length < n) align.push('none');
    const rows = raw.map((r) => {
      while (r.length < n) r.push('');
      return r;
    });
    const first = doc.line(d - 1);
    const cells = splitRow(cur.text);
    const col0 = pos - cur.from;
    let col = cells.findIndex((c) => col0 <= c.rawTo);
    if (col < 0) col = cells.length - 1;
    col = Math.max(0, Math.min(n - 1, col));
    const cell = cells[col];
    return {
      from: first.from,
      to: doc.line(end).to,
      indent: /^\s*/.exec(first.text)![0],
      align,
      rows,
      row: cur.number === d ? -1 : cur.number < d ? 0 : cur.number - d,
      col,
      offset: cell ? Math.max(0, Math.min(cell.text.length, col0 - cell.from)) : 0,
    };
  }
  return null;
}

interface Rendered {
  text: string;
  /** Offsets in `text` of each trimmed cell, by row of the model (the alignment row is not in here). */
  cells: Array<Array<{ from: number; to: number }>>;
  /** Offset of the start of each line of `text`: header, alignment row, body rows. */
  lineStarts: number[];
}

function pad(text: string, width: number, align: Align): string {
  const gap = width - displayWidth(text);
  if (gap <= 0) return text;
  if (align === 'right') return ' '.repeat(gap) + text;
  if (align === 'center') return ' '.repeat(gap >> 1) + text + ' '.repeat(gap - (gap >> 1));
  return text + ' '.repeat(gap);
}

function delimiterCell(width: number, align: Align): string {
  if (align === 'left') return ':' + '-'.repeat(width - 1);
  if (align === 'right') return '-'.repeat(width - 1) + ':';
  if (align === 'center') return ':' + '-'.repeat(width - 2) + ':';
  return '-'.repeat(width);
}

function render(indent: string, align: Align[], rows: string[][]): Rendered {
  const n = align.length;
  const widths = Array.from({ length: n }, (_, c) => Math.max(3, ...rows.map((r) => displayWidth(r[c] ?? ''))));
  const lines: string[] = [];
  const cells: Rendered['cells'] = [];
  const lineStarts: number[] = [];
  let offset = 0;
  const addLine = (line: string, rowCells?: Rendered['cells'][number]) => {
    lineStarts.push(offset);
    if (rowCells) cells.push(rowCells.map((c) => ({ from: c.from + offset, to: c.to + offset })));
    lines.push(line);
    offset += line.length + 1;
  };
  rows.forEach((row, r) => {
    let line = indent + '|';
    const spans: Array<{ from: number; to: number }> = [];
    for (let c = 0; c < n; c++) {
      const text = row[c] ?? '';
      const cell = pad(text, widths[c]!, align[c]!);
      const gap = Math.max(0, widths[c]! - displayWidth(text));
      const lead = align[c] === 'right' ? gap : align[c] === 'center' ? gap >> 1 : 0;
      const from = line.length + 1 + (text ? lead : 0);
      spans.push({ from, to: from + text.length });
      line += ' ' + cell + ' |';
    }
    addLine(line, spans);
    if (r === 0) addLine(indent + '| ' + align.map((a, c) => delimiterCell(widths[c]!, a)).join(' | ') + ' |');
  });
  return { text: lines.join('\n'), cells, lineStarts };
}

/** Pad the cells of the table around the caret so its pipes line up. */
export const formatTable: StateCommand = ({ state, dispatch }) => {
  const table = findTable(state, state.selection.main.head);
  if (!table) return false;
  const out = render(table.indent, table.align, table.rows);
  let head: number;
  if (table.row < 0) head = table.from + out.lineStarts[1]! + table.indent.length + 2;
  else {
    const span = out.cells[table.row]![table.col]!;
    head = table.from + span.from + Math.min(table.offset, span.to - span.from);
  }
  dispatch(
    state.update({
      changes: { from: table.from, to: table.to, insert: out.text },
      selection: EditorSelection.cursor(head),
      userEvent: 'input.format',
      scrollIntoView: true,
    }),
  );
  return true;
};

/** Put `text` (a table) on its own paragraph at the caret; the caret goes `caret` characters into it. */
function placeTable(text: string, caret: number, replaceSelection = false): StateCommand {
  return ({ state, dispatch }) => {
    const sel = state.selection.main;
    if (replaceSelection && !sel.empty) {
      dispatch(state.update({ changes: { from: sel.from, to: sel.to, insert: text }, selection: EditorSelection.cursor(sel.from + caret), userEvent: 'input.format', scrollIntoView: true }));
      return true;
    }
    const line = state.doc.lineAt(state.selection.main.head);
    let at: number;
    let before = '';
    let after = '';
    if (line.text.trim()) {
      at = line.to;
      before = '\n\n';
      if (line.number < state.doc.lines && state.doc.line(line.number + 1).text.trim()) after = '\n';
    } else {
      at = line.from;
      if (line.number > 1 && state.doc.line(line.number - 1).text.trim()) before = '\n';
    }
    dispatch(
      state.update({
        changes: { from: at, insert: before + text + after },
        selection: EditorSelection.cursor(at + before.length + caret),
        userEvent: 'input.format',
        scrollIntoView: true,
      }),
    );
    return true;
  };
}

/** Insert an empty table: a header row of `Column n`, an alignment row and `rows - 1` body rows. */
export function insertTable(rows: number, cols: number): StateCommand {
  const nRows = Math.max(1, Math.floor(rows));
  const nCols = Math.max(1, Math.floor(cols));
  const grid = [Array.from({ length: nCols }, (_, c) => t('table.column', { n: c + 1 }))];
  for (let r = 1; r < nRows; r++) grid.push(Array(nCols).fill(''));
  const out = render('', Array<Align>(nCols).fill('none'), grid);
  return placeTable(out.text, out.cells[nRows > 1 ? 1 : 0]![0]!.from);
}

/** A formatted table from rows of cell text; the first row is the header. */
export function formatRows(rows: string[][]): string {
  const n = Math.max(1, ...rows.map((r) => r.length));
  return render('', Array<Align>(n).fill('none'), rows.map((r) => Array.from({ length: n }, (_, c) => r[c] ?? ''))).text;
}

/** Insert a table made of `rows` (CSV read from the clipboard, say), the first row being the header. */
export function insertTableRows(rows: string[][], replaceSelection = false): StateCommand {
  return (target) => {
    if (rows.length === 0) return false;
    const text = formatRows(rows);
    const lines = text.split('\n');
    // The caret goes to the first body cell, or the first header cell of a table with no body.
    const at = lines.length > 2 ? lines[0]!.length + 1 + lines[1]!.length + 1 + 2 : 2;
    return placeTable(text, at, replaceSelection)(target);
  };
}

// --- Commands of the Table tab -------------------------------------------------------------------------

const unescapeCell = (s: string) => s.replace(/<br\s*\/?>/gi, '\n').replace(/\\\|/g, '|');
const csvField = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
/** CSV text of rows of fields. */
export const rowsToCsv = (rows: string[][]): string => rows.map((r) => r.map(csvField).join(',')).join('\n');

/** The table at the caret as CSV (header first), or null away from a table. */
export function tableCsv(state: EditorState): string | null {
  const table = findTable(state, state.selection.main.head);
  return table ? rowsToCsv(table.rows.map((r) => r.map(unescapeCell))) : null;
}

interface Edited {
  align: Align[];
  rows: string[][];
  /** Where the caret goes, as a row of `rows` (0 is the header) and a column. */
  row: number;
  col: number;
}

/** Rewrite the table at the caret as one transaction, formatted, with the caret in the cell `change` names. */
function rewrite(change: (t: TableModel, row: number) => Edited | null): StateCommand {
  return ({ state, dispatch }) => {
    const table = findTable(state, state.selection.main.head);
    if (!table) return false;
    // The alignment row counts as the header for what is above and below it.
    const next = change(table, Math.max(0, table.row));
    if (!next) return false;
    const out = render(table.indent, next.align, next.rows);
    const row = Math.max(0, Math.min(next.row, next.rows.length - 1));
    const span = out.cells[row]![Math.max(0, Math.min(next.col, next.align.length - 1))]!;
    dispatch(
      state.update({
        changes: { from: table.from, to: table.to, insert: out.text },
        selection: EditorSelection.cursor(table.from + span.from),
        userEvent: 'input.format',
        scrollIntoView: true,
      }),
    );
    return true;
  };
}

const blankRow = (n: number): string[] => Array<string>(n).fill('');

export function insertRow(where: 'above' | 'below'): StateCommand {
  return rewrite((t, r) => {
    // Nothing goes above the header.
    if (where === 'above' && r === 0) return null;
    const at = where === 'above' ? r : r + 1;
    const rows = t.rows.map((x) => x.slice());
    rows.splice(at, 0, blankRow(t.align.length));
    return { align: t.align, rows, row: at, col: t.col };
  });
}

export function insertColumn(where: 'left' | 'right'): StateCommand {
  return rewrite((t, r) => {
    const at = where === 'left' ? t.col : t.col + 1;
    const align = t.align.slice();
    align.splice(at, 0, 'none');
    const rows = t.rows.map((x) => {
      const copy = x.slice();
      copy.splice(at, 0, '');
      return copy;
    });
    return { align, rows, row: r, col: at };
  });
}

/** The header row stays: delete the table to be rid of it. */
export const deleteRow: StateCommand = rewrite((t, r) => {
  if (r === 0) return null;
  const rows = t.rows.map((x) => x.slice());
  rows.splice(r, 1);
  return { align: t.align, rows, row: Math.min(r, rows.length - 1), col: t.col };
});

/** The last column stays: delete the table to be rid of it. */
export const deleteColumn: StateCommand = rewrite((t, r) => {
  if (t.align.length < 2) return null;
  const align = t.align.slice();
  align.splice(t.col, 1);
  const rows = t.rows.map((x) => {
    const copy = x.slice();
    copy.splice(t.col, 1);
    return copy;
  });
  return { align, rows, row: r, col: Math.min(t.col, align.length - 1) };
});

export function alignColumn(to: Align): StateCommand {
  return rewrite((t, r) => {
    const align = t.align.slice();
    align[t.col] = to;
    return { align, rows: t.rows, row: r, col: t.col };
  });
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const DECIMAL = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
/** A column sorts as numbers only when every filled cell in it is a plain decimal; otherwise as words, throughout. */
const numeric = (cells: string[]) => cells.every((c) => c.trim() === '' || DECIMAL.test(c.trim()));
const asNumber = (c: string) => (c.trim() === '' ? Number.NEGATIVE_INFINITY : Number(c.trim().replace(/,/g, '')));

/** Sort the body rows by the column at the caret. Numbers sort as numbers, words without regard to case. */
export function sortColumn(dir: 'asc' | 'desc'): StateCommand {
  return rewrite((t, r) => {
    if (t.rows.length < 2) return null;
    const [head, ...body] = t.rows.map((x) => x.slice());
    const cell = (row: string[] | undefined) => row?.[t.col] ?? '';
    const byNumber = numeric(body.map(cell));
    const sign = dir === 'asc' ? 1 : -1;
    body.sort((p, q) => sign * (byNumber ? (asNumber(cell(p)) === asNumber(cell(q)) ? 0 : asNumber(cell(p)) < asNumber(cell(q)) ? -1 : 1) : collator.compare(cell(p), cell(q))));
    return { align: t.align, rows: [head!, ...body as string[][]], row: r, col: t.col };
  });
}

/** Remove the table at the caret, and the blank line after it. */
export const deleteTable: StateCommand = ({ state, dispatch }) => {
  const table = findTable(state, state.selection.main.head);
  if (!table) return false;
  let end = table.to;
  if (state.doc.sliceString(end, end + 1) === '\n') end++;
  if (state.doc.sliceString(end, end + 1) === '\n') end++;
  dispatch(state.update({ changes: { from: table.from, to: end }, selection: EditorSelection.cursor(table.from), userEvent: 'delete', scrollIntoView: true }));
  return true;
};

/** Move to a cell, reformatting the table; `step` is +1 for Tab and -1 for Shift-Tab. */
function move(step: 1 | -1): StateCommand {
  return ({ state, dispatch }) => {
    const table = findTable(state, state.selection.main.head);
    if (!table) return false;
    const n = table.align.length;
    let row = table.row;
    let col = table.col;
    if (row < 0) {
      // On the alignment row: forward goes to the first body cell, back to the last header cell.
      row = step > 0 ? 1 : 0;
      col = step > 0 ? 0 : n - 1;
    } else {
      col += step;
      if (col >= n) {
        col = 0;
        row++;
      } else if (col < 0) {
        col = n - 1;
        row--;
      }
    }
    if (row < 0) return true;
    const rows = table.rows.map((r) => r.slice());
    if (row >= rows.length) rows.push(Array<string>(n).fill(''));
    const out = render(table.indent, table.align, rows);
    const span = out.cells[row]![col]!;
    dispatch(
      state.update({
        changes: { from: table.from, to: table.to, insert: out.text },
        selection: EditorSelection.range(table.from + span.from, table.from + span.to),
        userEvent: 'input.format',
        scrollIntoView: true,
      }),
    );
    return true;
  };
}

export const tableNext: StateCommand = move(1);
export const tablePrev: StateCommand = move(-1);

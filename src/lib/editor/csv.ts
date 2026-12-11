// Delimited text (CSV from a file, TSV from a spreadsheet) to rows, and rows to a GFM table or back to CSV.
import { formatRows } from './tables';

export { rowsToCsv as tableToCsv } from './tables';

/** The separator the first line most likely uses: tab, then semicolon, then comma. */
function detect(text: string): string {
  let inQuotes = false;
  const counts: Record<string, number> = { '\t': 0, ';': 0, ',': 0 };
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === '\n' || ch === '\r')) break;
    else if (!inQuotes && ch in counts) counts[ch]!++;
  }
  if (counts['\t']! > 0) return '\t';
  if (counts[';']! > 0 && counts[';']! >= counts[',']!) return ';';
  return ',';
}

/** Rows of fields. Quoted fields may hold the separator, doubled quotes and line breaks. Blank lines are dropped. */
export function parseDelimited(text: string): string[][] {
  if (!text.trim()) return [];
  const sep = detect(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let wasQuoted = false;
  const endField = () => {
    row.push(field);
    field = '';
    wasQuoted = false;
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0]!.trim() !== '' || wasQuoted) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') {
      quoted = true;
      wasQuoted = true;
    } else if (ch === sep) endField();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else field += ch;
  }
  endRow();
  return rows;
}

/** An aligned GFM table: the first row is the header. Pipes are escaped and line breaks become `<br>`. */
export function rowsToTable(rows: string[][]): string {
  const cell = (s: string) => s.replace(/\\?\|/g, '\\|').replace(/\r?\n/g, '<br>').trim();
  const width = Math.max(1, ...rows.map((r) => r.length));
  return formatRows(rows.map((r) => Array.from({ length: width }, (_, c) => cell(r[c] ?? ''))));
}

// The front matter editor's model: the YAML block at the top of a document, read as key/value rows when every
// line is a plain `key: scalar` pair. Anything else (nested maps, lists, comments, TOML) is shown as it is, read-only.

export interface FmRow {
  key: string;
  value: string;
  /** The line as it was written, kept while the row is untouched so unrelated lines never change. */
  raw?: string;
  /** The value the row was read with. */
  original?: string;
}

export type FrontMatterModel =
  | { kind: 'none' }
  | { kind: 'rows'; rows: FmRow[] }
  | { kind: 'raw'; raw: string; why: 'nested' | 'toml' };

const BLOCK = /^(---|\+\+\+)[ \t]*\n(?:([\s\S]*?)\n)?(---|\.\.\.|\+\+\+)[ \t]*(?:\n|$)/;
const KEY = /^([A-Za-z0-9_][A-Za-z0-9_ .-]*?)[ \t]*:(?:[ \t]+(.*))?$/;

function unquote(v: string): string | null {
  const text = v.trim();
  if (text.startsWith('"')) {
    if (text.length < 2 || !text.endsWith('"')) return null;
    try {
      return JSON.parse(text) as string;
    } catch {
      return null;
    }
  }
  if (text.startsWith("'")) {
    if (text.length < 2 || !text.endsWith("'")) return null;
    return text.slice(1, -1).replace(/''/g, "'");
  }
  // Plain: a trailing comment is not part of the value; flow collections, anchors, tags and block scalars are not scalars.
  if (/^[[{&*!|>%@`]/.test(text)) return null;
  return text.replace(/\s+#.*$/, '');
}

export function parseFrontMatter(text: string): FrontMatterModel {
  const m = BLOCK.exec(text);
  if (!m) return { kind: 'none' };
  if (m[1] === '+++') return m[3] === '+++' ? { kind: 'raw', raw: m[2] ?? '', why: 'toml' } : { kind: 'none' };
  if (m[3] === '+++') return { kind: 'none' };
  const rows: FmRow[] = [];
  const seen = new Set<string>();
  for (const line of (m[2] ?? '').split('\n')) {
    if (line.trim() === '') continue;
    const k = KEY.exec(line);
    const value = k ? unquote(k[2] ?? '') : null;
    if (!k || value === null || seen.has(k[1]!)) return { kind: 'raw', raw: m[2] ?? '', why: 'nested' };
    seen.add(k[1]!);
    rows.push({ key: k[1]!, value, raw: line, original: value });
  }
  return { kind: 'rows', rows };
}

/** A value as YAML: plain when that reads back the same, double-quoted otherwise. */
function scalar(v: string): string {
  if (v === '') return '';
  const risky = /^(?:[-?:](?:\s|$)|[,[\]{}#&*!|>'"%@`])/.test(v) || /^\s|\s$/.test(v) || /:(?:\s|$)/.test(v) || /\s#/.test(v) || /[\n\r]/.test(v);
  return risky ? JSON.stringify(v) : v;
}

const lineOf = (r: FmRow): string => (r.raw !== undefined && r.value === r.original ? r.raw : `${r.key.trim()}:${r.value === '' ? '' : ` ${scalar(r.value)}`}`);

/** `text` with its front matter replaced by `rows` (no rows: no block). Throws for a block that is not made of plain rows. */
export function writeFrontMatter(text: string, rows: FmRow[]): string {
  const model = parseFrontMatter(text);
  if (model.kind === 'raw') throw new Error('The front matter has nested or complex values; it cannot be edited as rows.');
  const block = model.kind === 'rows' ? BLOCK.exec(text) : null;
  const rest = block ? text.slice(block[0].length) : text;
  if (rows.length === 0) return block ? rest.replace(/^\n/, '') : text;
  const head = `---\n${rows.map(lineOf).join('\n')}\n---\n`;
  if (block) return head + rest;
  return rest === '' ? head : `${head}\n${rest}`;
}

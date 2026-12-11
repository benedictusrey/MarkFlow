// The front matter editor's model: the YAML block at the top of a document, read as key/value rows when every
// line is a plain `key: scalar` pair (comments and blank lines are kept in place). Anything else (nested maps, lists, TOML) is shown as it is, read-only.

export interface FmRow {
  key: string;
  value: string;
  /** The line as it was written, kept while the row is untouched so unrelated lines never change. */
  raw?: string;
  /** The value the row was read with. */
  original?: string;
  /** How the value was quoted when it was read; a quoted value stays quoted. */
  quote?: 'double' | 'single';
  /** A comment or blank line: kept where it is, never shown as a row. */
  fixed?: boolean;
}

export type FrontMatterModel =
  | { kind: 'none' }
  | { kind: 'rows'; rows: FmRow[] }
  | { kind: 'raw'; raw: string; why: 'nested' | 'toml' };

const BLOCK = /^(---|\+\+\+)[ \t]*\n(?:([\s\S]*?)\n)?(---|\.\.\.|\+\+\+)[ \t]*(?:\n|$)/;
export const KEY_NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_ .-]*$/u;
const KEY = /^([\p{L}\p{N}_][\p{L}\p{N}_ .-]*?)[ \t]*:(?:[ \t]+(.*))?$/u;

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
    if (line.trim() === '' || line.trimStart().startsWith('#')) {
      rows.push({ key: '', value: '', raw: line, fixed: true });
      continue;
    }
    const k = KEY.exec(line);
    const value = k ? unquote(k[2] ?? '') : null;
    if (!k || value === null || seen.has(k[1]!)) return { kind: 'raw', raw: m[2] ?? '', why: 'nested' };
    seen.add(k[1]!);
    const t = (k[2] ?? '').trim();
    rows.push({ key: k[1]!, value, raw: line, original: value, quote: t.startsWith('"') ? 'double' : t.startsWith("'") ? 'single' : undefined });
  }
  return { kind: 'rows', rows };
}

// Plain forms YAML reads as something other than a string.
const TYPED = /^(?:true|false|yes|no|on|off|y|n|null|~|[-+]?(?:\d[\d_]*\.?\d*|\.\d+)(?:e[-+]?\d+)?|0x[\da-f]+|0o[0-7]+|[-+]?\.(?:inf|nan)|\d{4}-\d\d-\d\d(?:[Tt ][\d:.]+(?:Z|[-+][\d:]+)?)?)$/i;

/** A value as YAML: plain when that reads back the same string, quoted otherwise or when it was quoted before. */
function scalar(r: FmRow): string {
  const v = r.value;
  // A cleared value that was a string stays one (`key:` alone would read as null).
  if (v === '') return r.quote === 'single' ? "''" : r.original !== undefined && r.original !== '' ? '""' : r.quote ? '""' : '';
  const risky = /^(?:[-?:](?:\s|$)|[,[\]{}#&*!|>'"%@`])/.test(v) || /^\s|\s$/.test(v) || /:(?:\s|$)/.test(v) || /\s#/.test(v) || /[\n\r]/.test(v);
  // A row that was a plain true/123/date keeps that type; any other value that would turn into one is quoted.
  const keepsType = r.quote === undefined && r.original !== undefined && TYPED.test(r.original);
  if (r.quote === 'single' && !/[\n\r]/.test(v)) return `'${v.replace(/'/g, "''")}'`;
  return risky || r.quote || (TYPED.test(v) && !keepsType) ? JSON.stringify(v) : v;
}

const lineOf = (r: FmRow): string => (r.raw !== undefined && (r.fixed || r.value === r.original) ? r.raw : `${r.key.trim()}:${scalar(r) === '' ? '' : ` ${scalar(r)}`}`);

/** `text` with its front matter replaced by `rows` (no rows: no block). Throws for a block that is not made of plain rows. */
export function writeFrontMatter(text: string, rows: FmRow[]): string {
  const model = parseFrontMatter(text);
  if (model.kind === 'raw') throw new Error('The front matter has nested or complex values; it cannot be edited as rows.');
  const block = model.kind === 'rows' ? BLOCK.exec(text) : null;
  const rest = block ? text.slice(block[0].length) : text;
  if (rows.every((r) => r.fixed)) return block ? rest.replace(/^\n/, '') : text;
  const head = `---\n${rows.map(lineOf).join('\n')}\n---\n`;
  if (block) return head + rest;
  return rest === '' ? head : `${head}\n${rest}`;
}

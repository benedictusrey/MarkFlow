// A long document's preview keeps only the part near the viewport in the DOM (architecture A2, ruling R139).
//
// The backend's HTML is cut, as a string, into chunks of whole top-level blocks. A chunk near the viewport is in the
// page as its blocks; every other chunk is one empty placeholder of the height it had (or an estimate), carrying the
// source lines it stands for in `data-sourcepos`, so scroll sync and the reading position still work. Parsing,
// laying out, drawing math and diagrams, and the DOM itself then cost what a few screens cost, not the whole document.
//
// The HTML is sanitised by the backend and serialised by html5ever: tags are well formed, text and attribute values
// are escaped (text has no raw `<`), and there are no comments or raw-text elements. That is what makes a scan of the
// string enough to find where top-level blocks end.

/**
 * Documents whose HTML is longer than this are windowed; shorter ones are put in the page whole, as before. The
 * 100 KB document of the A15 benchmarks renders to about 400 KB and stays whole; the 1 MB one of the RAM budget
 * (about 4 MB of HTML) is windowed.
 */
export const WINDOW_THRESHOLD = 512 * 1024;
/** A chunk ends at the first block boundary past this many characters of HTML. */
export const CHUNK_CHARS = 24 * 1024;
/** Height a chunk is given before it has been seen, per character of its HTML, until real chunks are measured. */
export const DEFAULT_PX_PER_CHAR = 0.12;

export interface Chunk {
  /** Index in the document. */
  index: number;
  /** HTML of whole top-level blocks. */
  html: string;
  /** First and last source line of its blocks (0 when the blocks carry none). */
  start: number;
  end: number;
  /** Stable while the chunk's HTML does not change: measured heights are remembered under it. */
  key: string;
}

const VOID = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'];
/** Whether `html[from, to)` names a void element (html5ever writes names in lower case); allocates nothing. */
const isVoid = (html: string, from: number, to: number) => VOID.some((v) => v.length === to - from && html.startsWith(v, from));
const LT = 60; // <
const GT = 62; // >
const SLASH = 47;
const DQ = 34;
const SQ = 39;
const isNameChar = (c: number) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 45;

/** The first and last line of a `data-sourcepos="a:b-c:d"` between `from` and `to`, or zeros. */
function sourceLines(html: string, from: number, to: number): { start: number; last: number } {
  const at = html.indexOf('data-sourcepos="', from);
  if (at < 0 || at > to) return { start: 0, last: 0 };
  let i = at + 16;
  const num = () => {
    let n = 0;
    for (let c = html.charCodeAt(i); c >= 48 && c <= 57; c = html.charCodeAt(++i)) n = n * 10 + (c - 48);
    return n;
  };
  const start = num();
  while (i < to && html.charCodeAt(i) !== 45) i++; // to the '-'
  i++;
  return { start, last: num() };
}

/**
 * Where each top-level block of `html` ends (exclusive offsets), and the source lines of each. A hand scan, not a
 * regular expression: a megabyte document has hundreds of thousands of tags, and a match object (with its captured
 * strings) for each would leave tens of megabytes for the garbage collector right when the page is drawn.
 */
export function blocks(html: string): Array<{ end: number; start: number; last: number }> {
  const out: Array<{ end: number; start: number; last: number }> = [];
  const n = html.length;
  let depth = 0;
  let open: { start: number; last: number } | null = null;
  let i = html.indexOf('<');
  while (i >= 0 && i < n) {
    const closing = html.charCodeAt(i + 1) === SLASH;
    let j = i + (closing ? 2 : 1);
    const nameStart = j;
    while (j < n && isNameChar(html.charCodeAt(j))) j++;
    if (j === nameStart) {
      i = html.indexOf('<', i + 1);
      continue;
    }
    const nameEnd = j;
    // To the end of the tag; a quoted attribute value may hold '>'.
    let quote = 0;
    for (; j < n; j++) {
      const c = html.charCodeAt(j);
      if (quote) {
        if (c === quote) quote = 0;
      } else if (c === DQ || c === SQ) quote = c;
      else if (c === GT) break;
    }
    const tagEnd = j + 1;
    const selfClosing = !closing && (html.charCodeAt(j - 1) === SLASH || isVoid(html, nameStart, nameEnd));
    if (depth === 0 && !closing) open = sourceLines(html, nameEnd, j);
    if (closing) depth = Math.max(0, depth - 1);
    else if (!selfClosing) depth++;
    if (depth === 0 && open) {
      out.push({ end: tagEnd, start: open.start, last: open.last });
      open = null;
    }
    i = html.indexOf('<', tagEnd);
  }
  return out;
}

/** Cut `html` into chunks of whole top-level blocks of about `size` characters each. */
export function splitChunks(html: string, size = CHUNK_CHARS): Chunk[] {
  const list = blocks(html);
  const chunks: Chunk[] = [];
  let from = 0;
  let start = 0;
  let end = 0;
  const push = (to: number) => {
    const piece = html.slice(from, to);
    if (!piece.trim()) return;
    chunks.push({ index: chunks.length, html: piece, start, end, key: chunkKey(piece) });
  };
  for (const b of list) {
    if (!start && b.start) start = b.start;
    if (b.last) end = Math.max(end, b.last);
    if (b.end - from >= size) {
      push(b.end);
      from = b.end;
      start = 0;
      end = 0;
    }
  }
  push(html.length);
  return chunks;
}

/** A cheap identity for a chunk's HTML: its length and its two ends (a full hash of megabytes costs a frame). */
export function chunkKey(html: string): string {
  return `${html.length}|${html.slice(0, 96)}|${html.slice(-96)}`;
}

/** The chunk that holds source `line` (the nearest one before it when the line falls between chunks). */
export function chunkAtLine(chunks: readonly Chunk[], line: number): number {
  let best = 0;
  for (const c of chunks) {
    if (c.start && c.start <= line) best = c.index;
    if (c.start > line) break;
  }
  return best;
}

/** The chunk whose HTML carries `id="…"`, or -1. */
export function chunkWithId(chunks: readonly Chunk[], id: string): number {
  const needle = `id="${id.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  return chunks.findIndex((c) => c.html.includes(needle));
}

/** The placeholder for a chunk that is not in the page. */
export function placeholder(c: Chunk, height: number): string {
  const pos = c.start ? ` data-sourcepos="${c.start}:1-${Math.max(c.start, c.end)}:1"` : '';
  return `<div class="mf-hold" data-mf-chunk="${c.index}"${pos} style="block-size:${Math.max(1, Math.round(height * 100) / 100)}px" aria-hidden="true"></div>`;
}

/** `html` with `data-mf-chunk` on its first tag, so the page knows where each chunk starts. */
export function marked(c: Chunk): string {
  const m = /<[a-zA-Z][a-zA-Z0-9-]*/.exec(c.html);
  if (!m) return c.html;
  const at = m.index + m[0].length;
  return `${c.html.slice(0, at)} data-mf-chunk="${c.index}"${c.html.slice(at)}`;
}

/** The page's HTML: the chunks in `live` as their blocks (the first one marked), the others as placeholders. */
export function compose(chunks: readonly Chunk[], live: ReadonlySet<number>, height: (c: Chunk) => number): string {
  let html = '';
  for (const c of chunks) html += live.has(c.index) ? marked(c) : placeholder(c, height(c));
  return html;
}

/** Chunks of a new render that cover the source lines the live chunks of the previous render covered. */
export function carryLive(before: readonly Chunk[], live: ReadonlySet<number>, after: readonly Chunk[]): Set<number> {
  const next = new Set<number>();
  for (const i of live) {
    const old = before[i];
    if (!old) continue;
    for (const c of after) {
      if (c.start && old.start && c.start <= Math.max(old.start, old.end) && Math.max(c.start, c.end) >= old.start) next.add(c.index);
    }
    if (i < after.length && !old.start) next.add(i);
  }
  return next;
}

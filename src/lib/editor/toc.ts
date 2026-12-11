// The table of contents: a marker block holding a nested list of links to the headings, kept current on save.
import type { EditorView } from '@codemirror/view';

export const TOC_OPEN = '<!-- toc -->';
export const TOC_CLOSE = '<!-- /toc -->';

export interface TocHeading {
  level: number;
  text: string;
  slug: string;
  /** 1-based source line. */
  line: number;
}

/** A nested Markdown list of links to `headings`; a skipped level counts as one step. */
export function buildToc(headings: readonly TocHeading[]): string {
  const stack: number[] = [];
  return headings
    .map((h) => {
      while (stack.length && stack[stack.length - 1]! >= h.level) stack.pop();
      const depth = stack.length;
      stack.push(h.level);
      return `${'  '.repeat(depth)}- [${h.text.replace(/([[\]])/g, '\\$1')}](#${h.slug})`;
    })
    .join('\n');
}

/** The marker block as it is written: the markers around a blank line, the list, a blank line. */
export const tocBlock = (list: string, open = TOC_OPEN, close = TOC_CLOSE): string => `${open}\n\n${list ? `${list}\n\n` : ''}${close}`;

export interface TocRange {
  from: number;
  to: number;
  /** The markers as the writer spelled them. */
  open: string;
  close: string;
}

const OPEN_LINE = /^ {0,3}(<!--\s*toc\s*-->)/i;
const CLOSE_LINE = /^ {0,3}(<!--\s*\/toc\s*-->)/i;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * The marker block in `doc`: from the opening marker to the end of the closing one. Markers inside fenced code
 * and in indented code (four spaces or more) are not markers.
 */
export function findToc(doc: string): TocRange | null {
  let fence: string | null = null;
  let pos = 0;
  let open: { at: number; text: string } | null = null;
  for (const line of doc.split('\n')) {
    const f = FENCE.exec(line);
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length && /^\s*$/.test(line.slice(f[0].length))) fence = null;
    } else if (f) {
      fence = f[1]!;
    } else if (!open) {
      const m = OPEN_LINE.exec(line);
      if (m) open = { at: pos + line.indexOf(m[1]!), text: m[1]! };
    } else {
      const m = CLOSE_LINE.exec(line);
      if (m) return { from: open.at, to: pos + line.indexOf(m[1]!) + m[1]!.length, open: open.text, close: m[1]! };
    }
    pos += line.length + 1;
  }
  return null;
}

export interface TocChange {
  from: number;
  to: number;
  insert: string;
}

/**
 * The edit that brings the marker block of `text` up to date with `headings` (read from that same text), or
 * null when there is no block or it is current. The one function behind both the editor and Save all.
 */
export function tocChange(text: string, headings: readonly TocHeading[]): TocChange | null {
  const found = findToc(text);
  if (!found) return null;
  const first = text.slice(0, found.from).split('\n').length;
  const last = text.slice(0, found.to).split('\n').length;
  const block = tocBlock(buildToc(headings.filter((h) => h.line < first || h.line > last)), found.open, found.close);
  return text.slice(found.from, found.to) === block ? null : { from: found.from, to: found.to, insert: block };
}

/**
 * Bring the marker block of `view` up to date with the headings `getHeadings` reads from the text. One
 * transaction (one undo step); nothing is asked or changed when there is no marker block or it is current, or
 * when the text moved on while the headings were being read. True when the document changed.
 */
export async function refreshToc(view: EditorView, getHeadings: (text: string) => Promise<TocHeading[]>): Promise<boolean> {
  const text = view.state.doc.toString();
  if (!findToc(text)) return false;
  const headings = await getHeadings(text);
  if (view.state.doc.toString() !== text) return false;
  const change = tocChange(text, headings);
  if (!change) return false;
  view.dispatch({ changes: change, userEvent: 'input.toc' });
  return true;
}

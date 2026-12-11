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
export const tocBlock = (list: string): string => `${TOC_OPEN}\n\n${list ? `${list}\n\n` : ''}${TOC_CLOSE}`;

/** The marker block in `doc`: from the opening marker to the end of the closing one. */
export function findToc(doc: string): { from: number; to: number } | null {
  const open = /<!--\s*toc\s*-->/i.exec(doc);
  if (!open) return null;
  const close = /<!--\s*\/toc\s*-->/i.exec(doc.slice(open.index + open[0].length));
  if (!close) return null;
  return { from: open.index, to: open.index + open[0].length + close.index + close[0].length };
}

/**
 * Bring the marker block of `view` up to date with the headings `getHeadings` reads from the text. One
 * transaction (one undo step); nothing is asked or changed when there is no marker block or it is current, or
 * when the text moved on while the headings were being read. True when the document changed.
 */
export async function refreshToc(view: EditorView, getHeadings: (text: string) => Promise<TocHeading[]>): Promise<boolean> {
  const text = view.state.doc.toString();
  const found = findToc(text);
  if (!found) return false;
  const headings = await getHeadings(text);
  if (view.state.doc.toString() !== text) return false;
  const first = view.state.doc.lineAt(found.from).number;
  const last = view.state.doc.lineAt(found.to).number;
  const block = tocBlock(buildToc(headings.filter((h) => h.line < first || h.line > last)));
  if (text.slice(found.from, found.to) === block) return false;
  view.dispatch({ changes: { from: found.from, to: found.to, insert: block }, userEvent: 'input.toc' });
  return true;
}

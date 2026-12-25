// Keeps the reading position when the view changes and keeps split view in step. The maths is pure and
// works on "blocks": the Markdown source lines of a rendered element (from comrak's `data-sourcepos`)
// together with where that element sits vertically in its scroller.
import { EditorView } from '@codemirror/view';

export interface Block {
  /** First and last source line (1-based, inclusive). */
  start: number;
  end: number;
  /** Vertical extent in the scroller's content coordinates. */
  top: number;
  bottom: number;
}

/** `"3:1-5:10"` to its first and last line. */
export function parseSourcepos(pos: string | null | undefined): { start: number; end: number } | null {
  const m = /^(\d+):\d+-(\d+):\d+$/.exec(pos ?? '');
  if (!m) return null;
  const start = Number(m[1]);
  const end = Number(m[2]);
  return start >= 1 && end >= start ? { start, end } : null;
}

/**
 * The block that shows `line`: the deepest one (blocks are in document order, so nested ones come later)
 * that holds it; for a line between blocks, the block before it; before the first, the first.
 */
export function nearestBlock(blocks: readonly Block[], line: number): Block | null {
  let found: Block | null = null;
  let before: Block | null = null;
  for (const b of blocks) {
    if (b.start <= line) {
      before = b;
      if (line <= b.end) found = b;
    }
  }
  return found ?? before ?? blocks[0] ?? null;
}

/** The block after `from` in the page: the next one that starts below it and is not nested in it. */
function nextBlock(blocks: readonly Block[], from: Block): Block | null {
  const at = blocks.indexOf(from);
  for (let i = at + 1; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.start > from.end && b.top >= from.bottom - 0.5) return b;
  }
  return null;
}

/**
 * The source line (fractional: 4.5 is the middle of line 4) at vertical offset `y`. Between two blocks the
 * lines that no block shows (blank lines, markup) are spread over the gap.
 */
export function lineAtOffset(blocks: readonly Block[], y: number): number {
  let hit: Block | null = null;
  // A pixel of slack: a block whose top is a hair below `y` (fractional layout) is the one at the top.
  for (const b of blocks) if (b.top <= y + 1) hit = b;
  if (!hit) return 1;
  const span = hit.end - hit.start + 1;
  if (y <= hit.bottom) {
    const frac = hit.bottom > hit.top ? Math.min(1, Math.max(0, (y - hit.top) / (hit.bottom - hit.top))) : 0;
    return hit.start + Math.min(frac * span, span - 1e-6);
  }
  const next = nextBlock(blocks, hit);
  const first = hit.end + 1;
  if (!next || next.top <= hit.bottom) return first - 1e-6;
  const f = Math.min(1, (y - hit.bottom) / (next.top - hit.bottom));
  return first + f * (next.start - first) - 1e-6;
}

/** Where (vertical offset) source line `line` is; fractional lines interpolate. */
export function offsetOfLine(blocks: readonly Block[], line: number): number {
  const b = nearestBlock(blocks, line);
  if (!b) return 0;
  if (line < b.start) return b.top;
  if (line < b.end + 1) {
    const frac = (line - b.start) / (b.end - b.start + 1);
    return b.top + frac * (b.bottom - b.top);
  }
  // In the gap after the block.
  const next = nextBlock(blocks, b);
  const first = b.end + 1;
  if (!next || next.start <= first) return b.bottom;
  const f = Math.min(1, Math.max(0, (line - first) / (next.start - first)));
  return b.bottom + f * (next.top - b.bottom);
}

// ---------------------------------------------------------------------------------------------------
// The two views.

/**
 * The top-level blocks of a preview, in document order, measured against its scroller. Only the page's own
 * children are measured: asking for the box of something inside a block the browser has skipped (content-visibility)
 * makes it lay that block out, and a whole document of those takes half a second.
 */
export function measureBlocks(scroller: HTMLElement, article: HTMLElement): Block[] {
  const origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
  const out: Block[] = [];
  for (const el of article.children) {
    const pos = parseSourcepos(el.getAttribute('data-sourcepos'));
    if (!pos) continue;
    const r = el.getBoundingClientRect();
    if (r.height === 0) continue;
    out.push({ ...pos, top: r.top - origin, bottom: r.bottom - origin });
  }
  // The margin above the first block belongs to it: line 1 is the top of the page, not the top of its first letter.
  if (out[0]) out[0].top = 0;
  return out;
}

/** Source line (fractional) at the top of the preview's viewport. */
export function previewTopLine(scroller: HTMLElement, blocks: readonly Block[]): number {
  return lineAtOffset(blocks, scroller.scrollTop);
}

/** Scroll the preview so `line` is at the top; returns the scrollTop that was set. */
export function scrollPreviewTo(scroller: HTMLElement, blocks: readonly Block[], line: number, anchor = 0): number {
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const top = Math.min(max, Math.max(0, offsetOfLine(blocks, line) - anchor));
  scroller.scrollTop = top;
  return scroller.scrollTop;
}

/** Source line (fractional) at the top of the editor's viewport. */
export function editorTopLine(view: EditorView): number {
  const y = view.scrollDOM.getBoundingClientRect().top - view.documentTop;
  const block = view.lineBlockAtHeight(Math.max(0, y));
  const line = view.state.doc.lineAt(block.from);
  const frac = block.height > 0 ? Math.min(0.999, Math.max(0, (y - block.top) / block.height)) : 0;
  return line.number + frac;
}

/** Scroll the editor so `line` (fractional) is at the top. Settles through CodeMirror's own measuring. */
export function scrollEditorTo(view: EditorView, line: number): void {
  const doc = view.state.doc;
  const n = Math.min(doc.lines, Math.max(1, Math.floor(line)));
  const l = doc.line(n);
  view.dispatch({ effects: EditorView.scrollIntoView(l.from, { y: 'start', yMargin: 0 }) });
}

/** Continuous variant for following a scroll: sets scrollTop directly, with the fraction of the line. */
export function scrollEditorSmooth(view: EditorView, line: number): void {
  const doc = view.state.doc;
  const n = Math.min(doc.lines, Math.max(1, Math.floor(line)));
  const block = view.lineBlockAt(doc.line(n).from);
  const frac = line - n;
  view.scrollDOM.scrollTop = Math.max(0, block.top + frac * block.height + view.documentPadding.top);
}

/** Put the caret at the start of `line` and keep it in view. */
export function placeCaret(view: EditorView, line: number): void {
  const doc = view.state.doc;
  const pos = doc.line(Math.min(doc.lines, Math.max(1, Math.floor(line)))).from;
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'nearest', yMargin: 24 }) });
}

/**
 * Ask the preview to put the blocks of source `line` in the page now. A long document's preview keeps only the part
 * near the viewport in the DOM (reader/windowed.ts); everything else is a placeholder. Synchronous: measure after.
 */
export function revealLine(article: Element, line: number): void {
  article.dispatchEvent(new CustomEvent('mf-reveal-line', { detail: { line } }));
}

/**
 * Put `line` at the top of the preview and stay there while the page settles: blocks the browser has not
 * laid out yet are only estimated, so each pass measures again after the scroll has brought them into view.
 */
export function restorePreview(scroller: HTMLElement, article: HTMLElement, line: number, passes = 4): void {
  revealLine(article, Math.floor(line));
  let previous = Number.NaN;
  for (let i = 0; i < passes; i++) {
    const top = scrollPreviewTo(scroller, measureBlocks(scroller, article), line);
    if (Math.abs(top - previous) < 1) return;
    previous = top;
  }
}

/** True when a scroller is at (or within a pixel of) its end. */
export function atEnd(el: HTMLElement): boolean {
  return el.scrollHeight > el.clientHeight && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
}

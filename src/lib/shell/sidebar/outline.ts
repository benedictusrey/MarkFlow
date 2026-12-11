// The outline: the headings of the document on screen, read from the editor's own syntax tree (no round trip),
// and the edits that move a heading with everything under it.
import { ensureSyntaxTree, syntaxTree, syntaxTreeAvailable } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

export interface OutlineHeading {
  level: number;
  text: string;
  /** Start of the heading's line. */
  from: number;
  /** 1-based line. */
  line: number;
  /** A top-level heading. One inside a quote or a list is listed but cannot be dragged or used as a drop target. */
  movable: boolean;
}

/** Last line of a leading front matter block (0 when there is none): its `#` comments are not headings. */
function frontMatterEnd(state: EditorState): number {
  const doc = state.doc;
  if (doc.lines < 2 || doc.line(1).text.trimEnd() !== '---') return 0;
  for (let n = 2; n <= doc.lines; n++) {
    const t = doc.line(n).text.trimEnd();
    if (t === '---' || t === '...') return n;
  }
  return 0;
}

const ATX = /^ATXHeading([1-6])$/;
const SETEXT = /^SetextHeading([12])$/;

function collect(state: EditorState, tree: ReturnType<typeof syntaxTree>): OutlineHeading[] {
  const skip = frontMatterEnd(state);
  const out: OutlineHeading[] = [];
  tree.iterate({
    enter(node) {
      const atx = ATX.exec(node.name);
      const setext = atx ? null : SETEXT.exec(node.name);
      const m = atx ?? setext;
      if (!m) return;
      const line = state.doc.lineAt(node.from);
      if (line.number <= skip) return false;
      let text: string;
      if (atx) {
        text = state.doc.sliceString(node.from, node.to).replace(/^#{1,6}[ \t]*/, '').replace(/[ \t]+#+[ \t]*$/, '').replace(/^#+$/, '').trim();
      } else {
        text = state.doc.sliceString(node.from, node.to).split('\n')[0]!.trim();
      }
      const movable = node.node.parent?.name === 'Document';
      out.push({ level: Number(m[1]) + 0, text, from: line.from, line: line.number, movable });
      return false;
    },
  });
  return out;
}

/** The headings of `state` from the tree as it stands, or null while the parse has not reached the end (ask again later). */
export function readHeadings(state: EditorState): OutlineHeading[] | null {
  if (!syntaxTreeAvailable(state, state.doc.length)) return null;
  return collect(state, syntaxTree(state));
}

/** The headings of `state`; the parse is finished first when it is quick to do so. Used by the moves, which need all of them. */
export function extractHeadings(state: EditorState): OutlineHeading[] {
  const tree = ensureSyntaxTree(state, state.doc.length, 60);
  return tree ? collect(state, tree) : [];
}

/** Where the section of heading `i` ends: at the next heading of the same or a higher level, or the end of the document. */
export function sectionEnd(hs: readonly OutlineHeading[], i: number, docLength: number): number {
  const level = hs[i]!.level;
  for (let j = i + 1; j < hs.length; j++) if (hs[j]!.movable && hs[j]!.level <= level) return hs[j]!.from;
  return docLength;
}

/** The index of the heading whose section holds `pos` (-1 before the first heading). */
export function currentHeading(hs: readonly OutlineHeading[], pos: number): number {
  let lo = 0;
  let hi = hs.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (hs[mid]!.from <= pos) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return at;
}

export type Drop = { before: number } | { after: number };

/** Where in the document `drop` puts a section, or null when it names no heading. */
export function dropOffset(hs: readonly OutlineHeading[], drop: Drop, docLength: number): number | null {
  const i = 'before' in drop ? drop.before : drop.after;
  const target = hs[i];
  if (!target) return null;
  return 'before' in drop ? target.from : sectionEnd(hs, i, docLength);
}

/** Would dropping heading `index` at `drop` move anything? Not into its own section, not at either edge of it. */
export function canDrop(hs: readonly OutlineHeading[], index: number, drop: Drop, docLength: number): boolean {
  const me = hs[index];
  const dest = dropOffset(hs, drop, docLength);
  if (!me || !me.movable || dest === null) return false;
  const t = hs['before' in drop ? drop.before : drop.after];
  if (!t?.movable) return false;
  return !(dest >= me.from && dest <= sectionEnd(hs, index, docLength));
}

/** Move heading `index` with its section to `drop`, as one transaction. False when nothing would change. */
export function moveHeading(view: EditorView, index: number, drop: Drop): boolean {
  const state = view.state;
  const hs = extractHeadings(state);
  const len = state.doc.length;
  const me = hs[index];
  if (!me || !canDrop(hs, index, drop, len)) return false;
  const start = me.from;
  const end = sectionEnd(hs, index, len);
  const dest = dropOffset(hs, drop, len)!;
  const doc = state.doc.toString();
  // Two neighbouring blocks swap; the text before them and after them stays as it is.
  const lo = Math.min(start, dest);
  const hi = dest > start ? dest : end;
  const moved = doc.slice(start, end);
  const other = dest > start ? doc.slice(end, dest) : doc.slice(dest, start);
  const [first, second] = dest > start ? [other, moved] : [moved, other];
  const blank = /\n[ \t]*\n$/;
  // The document's own habit: a blank line before a heading, or none.
  const gap = blank.test(doc.slice(0, start)) || blank.test(moved) || blank.test(other) ? '\n\n' : '\n';
  const core = (x: string) => x.replace(/(\n[ \t]*)+$/, '');
  const atEnd = hi >= len;
  const tail = atEnd ? (/(\n[ \t]*)*$/.exec(doc)?.[0] ?? '') : gap;
  const head = core(first) + gap;
  const insert = head + core(second) + tail;
  const to = atEnd ? len : hi;
  view.dispatch({
    changes: { from: lo, to, insert },
    selection: { anchor: lo + (dest > start ? head.length : 0) },
    userEvent: 'move.heading',
    scrollIntoView: true,
  });
  return true;
}

/** Alt+Shift+Up / Down: swap with the neighbouring section of the same level. False at the edges. */
export function moveStep(view: EditorView, index: number, dir: 'up' | 'down'): boolean {
  const hs = extractHeadings(view.state);
  const me = hs[index];
  if (!me) return false;
  if (dir === 'up') {
    for (let j = index - 1; j >= 0; j--) {
      if (!hs[j]!.movable) continue;
      if (hs[j]!.level < me.level) return false;
      if (hs[j]!.level === me.level) return moveHeading(view, index, { before: j });
    }
    return false;
  }
  const next = hs.findIndex((h, j) => j > index && h.movable && h.level <= me.level);
  if (next < 0 || hs[next]!.level !== me.level) return false;
  return moveHeading(view, index, { after: next });
}

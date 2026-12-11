// Where a completion may open, read from the text before the caret. Pure (no view, no disk): it says which
// syntax the caret is in and what has been typed of it, and the sources fetch the matching items. A completion
// only ever follows a syntax trigger; plain prose, code, URLs, math and front matter (except its keys) give null.
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState, Text } from '@codemirror/state';

export type Trigger =
  /** After a fence that starts a block: `from` is where the typed language word starts. */
  | { kind: 'language'; from: number; typed: string }
  /** After `:` and two letters: `from` is the colon. */
  | { kind: 'emoji'; from: number; typed: string }
  /** At a key position inside the front matter. */
  | { kind: 'key'; from: number; typed: string }
  /** After `[` and some text: headings of this document and files beside it. `from` is after the `[`. */
  | { kind: 'linkText'; from: number; typed: string }
  /** After `![` and some text: image files. */
  | { kind: 'imageAlt'; from: number; typed: string }
  /** After `](`: `dir` is the folder part typed (`../notes/`), `typed` the name started in it. */
  | { kind: 'path'; from: number; typed: string; dir: string; image: boolean; destStart: number }
  /** After `#` in `](#` or `](file.md#`; `file` is the path before the `#` ('' for this document). */
  | { kind: 'anchor'; from: number; typed: string; file: string; destStart: number };

export interface Span {
  from: number;
  to: number;
}

/** How far a front matter block may reach before it is taken as not being one. */
const FRONT_MATTER_LINES = 400;
/** How far back display math is looked for (characters). */
const MATH_LOOKBACK = 4000;

/** The front matter block at the top of the document: from 0 to the end of its closing line; null when there is none or it is not closed. */
export function frontMatterRange(doc: Text): Span | null {
  if (doc.lines < 2) return null;
  const first = doc.line(1).text.trimEnd();
  if (first !== '---' && first !== '+++') return null;
  const last = Math.min(doc.lines, FRONT_MATTER_LINES);
  for (let n = 2; n <= last; n++) {
    const line = doc.line(n);
    const text = line.text.trimEnd();
    if (text === first || (first === '---' && text === '...')) return { from: 0, to: line.to };
  }
  return null;
}

const CODE_NODES = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'CodeText', 'CodeInfo']);
const NO_EMOJI_NODES = new Set([...CODE_NODES, 'URL', 'Autolink', 'HTMLTag', 'HTMLBlock', 'CommentBlock', 'ProcessingInstruction', 'LinkTitle']);

/** True when the caret (or the character before it) is inside a node whose name is in `names`. */
function inNode(state: EditorState, pos: number, names: ReadonlySet<string>): boolean {
  // The tree as far as it is parsed (a short wait at most); an unparsed region counts as "not sure", i.e. inside.
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, pos + 1), 30) ?? syntaxTree(state);
  for (let node: { name: string; parent: unknown } | null = tree.resolveInner(pos, -1); node; node = node.parent as typeof node) {
    if (names.has(node.name)) return true;
  }
  return false;
}

/** Is the caret inside inline `$...$` or display `$$...$$` math? */
function inMath(state: EditorState, lineFrom: number, before: string): boolean {
  const flat = before.replace(/\\\$/g, '');
  const display = state.sliceDoc(Math.max(0, lineFrom - MATH_LOOKBACK), lineFrom + before.length).match(/\$\$/g)?.length ?? 0;
  if (display % 2 === 1) return true;
  return (flat.replace(/\$\$/g, '').match(/\$/g)?.length ?? 0) % 2 === 1;
}

/** Does this fence line open a block (and not close one that is open)? */
function opensBlock(state: EditorState, lineFrom: number, lineTo: number): boolean {
  const tree = ensureSyntaxTree(state, lineTo, 30);
  if (!tree) return false;
  const lineNo = state.doc.lineAt(lineFrom).number;
  for (let node: { name: string; from: number; parent: unknown } | null = tree.resolveInner(lineTo, -1); node; node = node.parent as typeof node) {
    if (node.name === 'FencedCode') return state.doc.lineAt(node.from).number === lineNo;
  }
  return false;
}

const safeDecode = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

const FENCE = /^( {0,3})(`{3,}|~{3,})([^\s`]*)$/;
const URL_POSITION = /(!?)\[[^[\]]*\]\((<[^>)\n]*|[^)\s<>]*)$/;
const LABEL = /(!?)\[([^[\]]*)$/;
const EMOJI = /(?<![\p{L}\p{N}_:])(:[A-Za-z][A-Za-z0-9_+-]+)$/u;
/** The word being typed sits in an address: a scheme, `www.` or a link to a web page. */
const WEB_TOKEN = /(?:^|\s)\S*(?:\b[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\bmailto:)\S*$/i;
const SCHEME = /^[a-z][a-z0-9+.-]+:/i;

/**
 * What the caret is at the start of, or null. `explicit` is a request (Ctrl+Space): it may open on less typed
 * text (an empty language, a label with nothing in it yet).
 */
export function triggerAt(state: EditorState, pos: number, explicit: boolean): Trigger | null {
  const doc = state.doc;
  const line = doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from);
  const after = line.text.slice(pos - line.from);

  const fm = frontMatterRange(doc);
  if (fm && pos <= fm.to) {
    // Inside the block (not on its delimiter lines): keys at the start of a line, nothing else.
    const delimiter = line.number === 1 || line.number === doc.lineAt(fm.to).number;
    if (delimiter || doc.line(1).text.trimEnd() !== '---' || !/^\s*$/.test(after)) return null;
    if (/^[A-Za-z_][\w-]*$/.test(before) || (before === '' && explicit)) return { kind: 'key', from: line.from, typed: before };
    return null;
  }

  // A fence that starts a block.
  const fence = FENCE.exec(before);
  if (fence) {
    const typed = fence[3]!;
    if (!/^[\w+#.-]*$/.test(typed) || (typed === '' && !explicit) || !/^\s*$/.test(after) || !opensBlock(state, line.from, line.to)) return null;
    return { kind: 'language', from: pos - typed.length, typed };
  }
  // Cheap look at the text before the caret first: prose that has no trigger in it costs nothing more.
  const url = URL_POSITION.exec(before);
  const emoji = url ? null : EMOJI.exec(before);
  const label = url ? null : LABEL.exec(before);
  if (!url && !emoji && !label) return null;
  // Inside code, or inside a code span that is still being written (an odd number of backticks so far).
  if (inNode(state, pos, CODE_NODES) || (before.match(/`/g)?.length ?? 0) % 2 === 1) return null;

  // The destination of a link or an image.
  if (url) {
    const raw = url[2]!;
    const dest = raw.startsWith('<') ? raw.slice(1) : raw;
    if (dest.startsWith('/') || dest.startsWith('\\') || SCHEME.test(dest) || /^[A-Za-z]:/.test(dest)) return null;
    const destStart = pos - raw.length;
    const hash = dest.indexOf('#');
    if (hash >= 0) {
      if (url[1]) return null;
      const typed = dest.slice(hash + 1);
      return { kind: 'anchor', from: pos - typed.length, typed, file: safeDecode(dest.slice(0, hash)), destStart };
    }
    const slash = Math.max(dest.lastIndexOf('/'), dest.lastIndexOf('\\'));
    const typed = dest.slice(slash + 1);
    return { kind: 'path', from: pos - typed.length, typed, dir: safeDecode(dest.slice(0, slash + 1)), image: url[1] === '!', destStart };
  }

  // `:name`, before the label check: it also ends inside labels.
  if (emoji && !WEB_TOKEN.test(before) && !inNode(state, pos - 1, NO_EMOJI_NODES) && !inMath(state, line.from, before)) {
    return { kind: 'emoji', from: pos - emoji[1]!.length, typed: emoji[1]!.slice(1) };
  }

  if (label) {
    const typed = label[2]!;
    const open = pos - typed.length - 1;
    // Wiki links, footnotes, task boxes and the label of a link that is already written are not for completion.
    if (doc.sliceString(Math.max(0, open - 1), open) === '[' || typed.startsWith('^') || typed.startsWith(' ')) return null;
    if (/^[xX]$/.test(typed) && !explicit) return null;
    if (/^[^[\]]*\]/.test(after)) return null;
    if (label[1]) return { kind: 'imageAlt', from: pos - typed.length, typed };
    if (typed === '' && !explicit) return null;
    return { kind: 'linkText', from: pos - typed.length, typed };
  }
  return null;
}

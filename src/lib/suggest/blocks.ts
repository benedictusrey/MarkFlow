// The top-level blocks of a document, read from the Lezer tree the editor already has: what the Rust checks are sent.
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState, Text } from '@codemirror/state';
import { headingsOfState } from '../editor/completions/headings';
import { frontMatterRange } from '../editor/completions/trigger';
import type { OutlineOut } from '../ipc/suggest';
import type { TextRange } from './types';

/** A block longer than this is not proofread (a wall of text with no blank line is not prose). */
export const BLOCK_MAX = 200_000;
/** The document is parsed this long, at most, to its end (once per scan). */
const PARSE_MS = 100;

type Tree = ReturnType<typeof syntaxTree>;

export interface Block {
  /** Where it starts: the id Rust hands back with the answer. */
  id: number;
  from: number;
  to: number;
  /** The Lezer node name, a heading's level left off. */
  kind: string;
  text: string;
}

const overlaps = (a: TextRange, b: TextRange) => a.from <= b.to && b.from <= a.to;

/**
 * The top-level blocks that overlap both `visible` and one of `changed`. Two lists of the same kind that follow each
 * other are one block (`- a` then `* b` is two lists to CommonMark, but one to a writer, and the mixed-markers hint
 * needs to see both). Front matter, rules and over-long blocks are left out.
 */
export function collectBlocks(state: EditorState, changed: TextRange[], visible: TextRange, parsed?: Tree | null): Block[] {
  const doc = state.doc;
  const tree = (parsed === undefined ? ensureSyntaxTree(state, Math.min(doc.length, visible.to), PARSE_MS) : parsed) ?? syntaxTree(state);
  const fm = frontMatterRange(doc);
  const all: Array<Block & { name: string }> = [];
  const cur = tree.cursor();
  if (!cur.firstChild()) return [];
  do {
    if (cur.from > visible.to) break;
    if (cur.name === 'HorizontalRule' || (fm && cur.from < fm.to)) continue;
    const prev = all.at(-1);
    if (prev && prev.name === cur.name && (cur.name === 'BulletList' || cur.name === 'OrderedList') && doc.sliceString(prev.to, cur.from).trim() === '') {
      prev.to = cur.to;
      continue;
    }
    all.push({ id: cur.from, from: cur.from, to: cur.to, kind: '', text: '', name: cur.name });
  } while (cur.nextSibling());
  const out: Block[] = [];
  for (const b of all) {
    if (b.to - b.from > BLOCK_MAX || !overlaps(b, visible) || !changed.some((r) => overlaps(b, r))) continue;
    const kind = b.name === 'BulletList' || b.name === 'OrderedList' ? 'List' : b.name.replace(/[1-6]$/, '');
    out.push({ id: b.id, from: b.from, to: b.to, kind, text: doc.sliceString(b.from, b.to) });
  }
  return out;
}

/** Every heading of the document, in order: its level, slug and words, and the block it is (its start). */
export const outlineOf = (state: EditorState, parsed?: Tree | null): OutlineOut[] => headingsOfState(state, parsed).map((h) => ({ block: h.from, level: h.level, slug: h.slug, text: h.text }));

const anchorCache = new WeakMap<Text, string[]>();

/**
 * The anchors of a document besides its headings, in the forms the preview renders them: the `id` and `name` values
 * of its HTML and the targets of its footnotes, each also with the preview's `user-content-` prefix. Rust reads the
 * same from other documents (`scan::extra_anchors`).
 */
export function extraAnchors(doc: Text): string[] {
  const known = anchorCache.get(doc);
  if (known) return known;
  const text = doc.toString();
  const out = new Set<string>();
  const add = (name: string) => {
    out.add(name);
    out.add(`user-content-${name}`);
  };
  if (text.includes('id') || text.includes('name') || text.includes('ID') || text.includes('NAME')) {
    for (const m of text.matchAll(/<[a-z][^<>]*?\s(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
      const v = m[1] ?? m[2] ?? m[3];
      if (v) add(v);
    }
  }
  if (text.includes('[^')) {
    for (const m of text.matchAll(/^ {0,3}\[\^([^\]\s]+)\]:/gm)) {
      add(`fn-${m[1]}`);
      add(`fnref-${m[1]}`);
    }
  }
  const list = [...out];
  anchorCache.set(doc, list);
  return list;
}

export interface DocumentScan {
  blocks: Block[];
  outline: OutlineOut[];
  anchors: string[];
  /** False when the document could not be parsed to its end in time: the outline is then not to be trusted. */
  complete: boolean;
}

/** What one scan sends: the blocks to look at and what they are judged against, with a single parse of the document. */
export function scanDocument(state: EditorState, changed: TextRange[], visible: TextRange): DocumentScan {
  const tree = ensureSyntaxTree(state, state.doc.length, PARSE_MS);
  return {
    blocks: collectBlocks(state, changed, visible, tree),
    outline: tree ? outlineOf(state, tree) : [],
    anchors: extraAnchors(state.doc),
    complete: tree !== null,
  };
}

// The headings of the document being edited, read from the syntax tree (no round trip to the renderer), with the
// same slugs the preview gives them: GitHub's, a repeat numbered -1, -2.
import { ensureSyntaxTree } from '@codemirror/language';
import type { EditorState, Text } from '@codemirror/state';
import { slugify } from '../inserts';
import { frontMatterRange } from './trigger';

export interface DocHeading {
  level: number;
  /** The heading as plain text (marks and link addresses taken out). */
  text: string;
  slug: string;
  /** Start of the heading in the document. */
  from: number;
}

/** A function that turns heading texts into slugs, in document order: the second `Intro` is `intro-1`. */
export function createSlugger(): (text: string) => string {
  const used = new Set<string>();
  return (text) => {
    const base = slugify(text);
    let slug = base;
    for (let n = 1; used.has(slug); n++) slug = `${base}-${n}`;
    used.add(slug);
    return slug;
  };
}

/** Nodes whose text is syntax, not words: the `#`, `*`, `` ` ``, `[`, `](` and the address of a link. */
const DROP = new Set(['HeaderMark', 'EmphasisMark', 'CodeMark', 'LinkMark', 'URL', 'LinkTitle', 'LinkLabel', 'StrikethroughMark', 'HTMLTag', 'Escape']);

const LEVEL = /^(?:ATXHeading|SetextHeading)([1-6])$/;
const cache = new WeakMap<Text, DocHeading[]>();

/** The headings of the document in `state`, in order. Cached per document text. */
export function headingsOfState(state: EditorState, parsed?: Tree | null): DocHeading[] {
  const doc = state.doc;
  const known = cache.get(doc);
  if (known) return known;
  // A caller that has parsed the document already hands the tree over (`null`: it could not be parsed to the end).
  const tree = parsed === undefined ? ensureSyntaxTree(state, doc.length, 100) : parsed;
  const out: DocHeading[] = [];
  if (!tree) return out;
  const fm = frontMatterRange(doc);
  const slug = createSlugger();
  tree.iterate({
    enter(node) {
      const m = LEVEL.exec(node.name);
      if (!m) return;
      if (fm && node.from < fm.to) return false;
      const text = plainText(tree, doc, node.from, node.to);
      out.push({ level: Number(m[1]), text, slug: slug(text), from: node.from });
      return false;
    },
  });
  cache.set(doc, out);
  return out;
}

type Tree = NonNullable<ReturnType<typeof ensureSyntaxTree>>;

/** The words of a heading: its source without the marks, link addresses and escapes. */
function plainText(tree: Tree, doc: Text, from: number, to: number): string {
  const drops: Array<[number, number]> = [];
  tree.iterate({
    from,
    to,
    enter(n) {
      if (n.name === 'Escape') {
        drops.push([n.from, n.from + 1]);
        return false;
      }
      if (DROP.has(n.name)) {
        drops.push([n.from, n.to]);
        return false;
      }
    },
  });
  drops.sort((a, b) => a[0] - b[0]);
  let out = '';
  let at = from;
  for (const [f, t] of drops) {
    if (f > at) out += doc.sliceString(at, f);
    at = Math.max(at, t);
  }
  out += doc.sliceString(at, to);
  return out.replace(/\s*\n\s*/g, ' ').trim();
}

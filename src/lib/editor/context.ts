// What the caret is inside (a table, a code block, an image, a link), read from the Markdown syntax tree. The
// ribbon's contextual tabs ask this. It is looked at at most once per frame and only after the keystroke has
// been handled, so typing never waits for it; a change is announced only when the answer is different.
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { EditorHandle } from './createEditor';

export type ContextKind = 'table' | 'code' | 'image' | 'link';

export interface EditorContext {
  readonly kinds: ReadonlySet<ContextKind>;
}

const NODE_KIND: Record<string, ContextKind> = {
  Table: 'table',
  FencedCode: 'code',
  CodeBlock: 'code',
  Image: 'image',
  Link: 'link',
};

const EMPTY: EditorContext = { kinds: new Set() };
let current: EditorContext = EMPTY;
const listeners = new Set<() => void>();

export const editorContext = (): EditorContext => current;

export function subscribeContext(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** The kinds of element the main caret of `state` is inside. */
export function contextOf(state: EditorState): ReadonlySet<ContextKind> {
  const head = state.selection.main.head;
  let tree = syntaxTree(state);
  // A caret past what has been parsed so far (a long document just opened): a few milliseconds are enough.
  if (tree.length < head) tree = ensureSyntaxTree(state, head, 5) ?? tree;
  const kinds = new Set<ContextKind>();
  for (let node: { name: string; parent: unknown } | null = tree.resolveInner(head, -1); node; node = node.parent as typeof node) {
    const kind = NODE_KIND[node.name];
    if (kind) kinds.add(kind);
  }
  return kinds;
}

function publish(kinds: ReadonlySet<ContextKind>): void {
  if (kinds.size === current.kinds.size && [...kinds].every((k) => current.kinds.has(k))) return;
  current = kinds.size === 0 ? EMPTY : { kinds };
  [...listeners].forEach((cb) => cb());
}

/** Look at the editor again now (after a tab switch, which does not announce itself). */
export function refreshContext(handle: EditorHandle | null): void {
  publish(handle ? contextOf(handle.view.state) : new Set());
}

/** Follow `handle`: its caret and text are read at most once per frame. Returns a function that stops following. */
export function trackEditor(handle: EditorHandle): () => void {
  let frame = 0;
  const off = handle.onSelect(() => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      refreshContext(handle);
    });
  });
  refreshContext(handle);
  return () => {
    off();
    cancelAnimationFrame(frame);
    publish(new Set());
  };
}

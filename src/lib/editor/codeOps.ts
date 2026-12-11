// The fenced code block the caret is in: its language, its code, and the edits the Code tab makes to it.
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState, type StateCommand } from '@codemirror/state';

export interface Fence {
  from: number;
  to: number;
  /** The language word after the opening fence ('' when there is none). */
  lang: string;
  /** The info string's range on the opening line (empty range when there is none). */
  infoFrom: number;
  infoTo: number;
  /** The code between the fences. */
  codeFrom: number;
  codeTo: number;
}

const OPEN = /^(\s*(?:`{3,}|~{3,}))([ \t]*)([^\s`]*)/;

export function fenceAt(state: EditorState): Fence | null {
  const head = state.selection.main.head;
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, head + 1), 50);
  let node = tree?.resolveInner(head, -1) ?? null;
  while (node && node.name !== 'FencedCode') node = node.parent;
  if (!node) return null;
  const first = state.doc.lineAt(node.from);
  const m = OPEN.exec(first.text);
  if (!m) return null;
  const last = state.doc.lineAt(node.to);
  const closes = last.number > first.number && /^\s*(?:`{3,}|~{3,})\s*$/.test(last.text);
  const infoFrom = first.from + m[1]!.length + m[2]!.length;
  return {
    from: node.from,
    to: node.to,
    lang: m[3]!,
    infoFrom,
    infoTo: infoFrom + m[3]!.length,
    codeFrom: Math.min(first.to + 1, node.to),
    codeTo: closes ? Math.max(first.to + 1, last.from - 1) : node.to,
  };
}

/** The code of the block at the caret, without the fences. */
export function codeOf(state: EditorState): string | null {
  const f = fenceAt(state);
  return f ? state.sliceDoc(f.codeFrom, f.codeTo) : null;
}

/** Name the language on the opening fence (an empty name removes it). */
export function setFenceLanguage(lang: string): StateCommand {
  return ({ state, dispatch }) => {
    const f = fenceAt(state);
    if (!f) return false;
    const clean = lang.replace(/[^\w+#.-]/g, '');
    dispatch(state.update({ changes: { from: f.infoFrom, to: f.infoTo, insert: clean }, userEvent: 'input.format', scrollIntoView: true }));
    return true;
  };
}

/** Pretty-print the JSON in a block whose language is json (two spaces); declines when it does not parse. */
export const formatJsonBlock: StateCommand = ({ state, dispatch }) => {
  const f = fenceAt(state);
  if (!f || f.lang.toLowerCase() !== 'json') return false;
  const code = state.sliceDoc(f.codeFrom, f.codeTo);
  let pretty: string;
  try {
    pretty = JSON.stringify(JSON.parse(code), null, 2);
  } catch {
    return false;
  }
  dispatch(
    state.update({
      changes: { from: f.codeFrom, to: f.codeTo, insert: pretty },
      selection: EditorSelection.cursor(f.codeFrom),
      userEvent: 'input.format',
      scrollIntoView: true,
    }),
  );
  return true;
};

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
  /** The indentation of the opening fence; the code lines carry it too. */
  indent: string;
  /** The code between the fences. */
  codeFrom: number;
  codeTo: number;
}

const OPEN = /^(\s*(?:`{3,}|~{3,}))([ \t]*)([^\s`]*)/;

/** What is left of a JSON document that cannot be read losslessly. */
type Tok = { t: 'str' | 'num' | 'lit' | 'p'; v: string };

const ATOM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
const WS = /\s/;
/** Deeper nesting than this is declined, so a hostile document cannot exhaust the stack. */
const MAX_DEPTH = 512;

function tokenize(src: string): Tok[] | null {
  const open: string[] = [];
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (WS.test(c)) i++;
    else if ('{}[],:'.includes(c)) {
      if (c === '{' || c === '[') {
        if (open.push(c) > MAX_DEPTH) return null;
      } else if (c === '}' || c === ']') {
        // A closer with nothing open, or of the other kind, is no JSON.
        if (open.pop() !== (c === '}' ? '{' : '[')) return null;
      }
      out.push({ t: 'p', v: c });
      i++;
    }
    else if (c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== '"') {
        if (src[j] === '\n') return null;
        j += src[j] === '\\' ? 2 : 1;
      }
      if (j >= src.length) return null;
      out.push({ t: 'str', v: src.slice(i, j + 1) });
      i = j + 1;
    } else {
      ATOM.lastIndex = i;
      const m = ATOM.exec(src);
      if (!m) return null;
      out.push({ t: /^[-\d]/.test(m[0]) ? 'num' : 'lit', v: m[0] });
      i += m[0].length;
    }
  }
  return out;
}

/**
 * Re-indent JSON with two spaces without parsing it into values: key order, number text (however long),
 * duplicate keys and string escapes stay exactly as written. Null when the text is not JSON.
 */
export function reindentJson(src: string, indent = ''): string | null {
  const toks = tokenize(src);
  if (!toks || toks.length === 0) return null;
  let at = 0;
  const pad = (d: number) => indent + '  '.repeat(d);
  const value = (d: number): string | null => {
    const tok = toks[at++];
    if (!tok) return null;
    if (tok.t !== 'p') return tok.v;
    if (tok.v !== '{' && tok.v !== '[') return null;
    const close = tok.v === '{' ? '}' : ']';
    if (toks[at]?.v === close && toks[at]?.t === 'p') {
      at++;
      return tok.v + close;
    }
    const items: string[] = [];
    for (;;) {
      let item = '';
      if (tok.v === '{') {
        const key = toks[at++];
        if (!key || key.t !== 'str' || toks[at++]?.v !== ':') return null;
        item = key.v + ': ';
      }
      const v = value(d + 1);
      if (v === null) return null;
      items.push(pad(d + 1) + item + v);
      const next = toks[at++];
      if (next?.t === 'p' && next.v === ',') continue;
      if (next?.t === 'p' && next.v === close) break;
      return null;
    }
    return tok.v + '\n' + items.join(',\n') + '\n' + pad(d) + close;
  };
  const body = value(0);
  if (body === null || at !== toks.length) return null;
  return body;
}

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
    indent: /^\s*/.exec(first.text)![0],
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
  const pretty = reindentJson(code, f.indent);
  if (pretty === null) return false;
  dispatch(
    state.update({
      changes: { from: f.codeFrom, to: f.codeTo, insert: f.indent + pretty },
      selection: EditorSelection.cursor(f.codeFrom),
      userEvent: 'input.format',
      scrollIntoView: true,
    }),
  );
  return true;
};

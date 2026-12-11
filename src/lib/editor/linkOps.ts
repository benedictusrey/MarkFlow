// The Markdown link the caret is in, and what the Link tab does to it.
import { EditorSelection, type EditorState, type StateCommand } from '@codemirror/state';

export interface LinkInfo {
  from: number;
  to: number;
  text: string;
  url: string;
  /** The title as written, quotes included, or undefined. */
  title?: string;
}

const LINK = /(?<!!)\[([^\]\n]*)\]\(\s*<?([^)\s>]*)>?(?:\s+("[^"]*"|'[^']*'))?\s*\)/g;

export function linkAt(state: EditorState): LinkInfo | null {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  for (const m of line.text.matchAll(LINK)) {
    const from = line.from + m.index!;
    if (head >= from && head <= from + m[0].length) return { from, to: from + m[0].length, text: m[1]!, url: m[2]!, title: m[3] };
  }
  return null;
}

/** The heading slug a `#anchor` link names; a malformed percent escape (`#100%`) is taken as written. */
export function anchorSlug(url: string): string {
  const raw = url.replace(/^#/, '');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export type LinkKind = 'web' | 'anchor' | 'file' | 'other';

export function classifyLink(url: string): LinkKind {
  const u = url.trim();
  if (!u) return 'other';
  if (/^(?:https?:|mailto:)/i.test(u)) return 'web';
  if (u.startsWith('#')) return u.length > 1 ? 'anchor' : 'other';
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//')) return 'other';
  return 'file';
}

export const editLink = (text: string, url: string): StateCommand => ({ state, dispatch }) => {
  const l = linkAt(state);
  if (!l) return false;
  const out = `[${text.replace(/[[\]\n]/g, ' ')}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20')}${l.title ? ` ${l.title}` : ''})`;
  dispatch(state.update({ changes: { from: l.from, to: l.to, insert: out }, selection: EditorSelection.cursor(l.from + out.length), userEvent: 'input.format', scrollIntoView: true }));
  return true;
};

export const unlink: StateCommand = ({ state, dispatch }) => {
  const l = linkAt(state);
  if (!l) return false;
  dispatch(state.update({ changes: { from: l.from, to: l.to, insert: l.text }, selection: EditorSelection.cursor(l.from + l.text.length), userEvent: 'input.format', scrollIntoView: true }));
  return true;
};

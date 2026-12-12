// What each action sends (A8): the selection or the paragraph at the caret with its heading path; for continue and
// ghost text the paragraph and the 1,500 characters before it; for summarise, outline and titles the selection or the
// document (24,000 characters at most). Pure functions of an editor state, so what leaves the machine is testable.
import type { EditorState, Text } from '@codemirror/state';
import { headingsOfState } from '../editor/completions/headings';
import type { AiAction, AiPayload } from './run';

/** Characters before the paragraph that continue and ghost text send along. */
export const BEFORE_CHARS = 1500;
/** The most text of the whole document an action sends. */
export const DOC_CAP = 24_000;

export interface Target {
  from: number;
  to: number;
  text: string;
  headingPath: string[];
}

/** The headings above `pos`, outermost first: a heading of the same or a higher level replaces the ones it closes. */
export function headingPathAt(state: EditorState, pos: number): string[] {
  const stack: Array<{ level: number; text: string }> = [];
  for (const h of headingsOfState(state)) {
    if (h.from >= pos) break;
    while (stack.length && stack.at(-1)!.level >= h.level) stack.pop();
    stack.push({ level: h.level, text: h.text });
  }
  return stack.map((h) => h.text);
}

/** The lines around `pos` up to the blank ones: where a paragraph starts and ends, or null on a blank line. */
export function paragraphAt(doc: Text, pos: number): { from: number; to: number } | null {
  let line = doc.lineAt(pos);
  if (line.text.trim() === '') return null;
  let first = line.number;
  let last = line.number;
  while (first > 1 && doc.line(first - 1).text.trim() !== '') first--;
  while (last < doc.lines && doc.line(last + 1).text.trim() !== '') last++;
  line = doc.line(first);
  return { from: line.from, to: doc.line(last).to };
}

/** The selection, or else the paragraph at the caret; null when there is neither. */
export function rewriteTarget(state: EditorState): Target | null {
  const { from, to, empty } = state.selection.main;
  if (!empty) return { from, to, text: state.doc.sliceString(from, to), headingPath: headingPathAt(state, from) };
  const p = paragraphAt(state.doc, from);
  return p ? { from: p.from, to: p.to, text: state.doc.sliceString(p.from, p.to), headingPath: headingPathAt(state, p.from) } : null;
}

export interface ContinueTarget {
  /** Where the new text goes: the caret. */
  at: number;
  /** The paragraph up to the caret. */
  text: string;
  /** Up to 1,500 characters before the paragraph, then the paragraph. */
  before: string;
  headingPath: string[];
}

/** What continue and ghost text send: the paragraph at the caret (up to the caret) and what precedes it. */
export function continueTarget(state: EditorState, at: number = state.selection.main.head): ContinueTarget {
  const doc = state.doc;
  const p = paragraphAt(doc, at);
  const start = p ? p.from : at;
  const text = doc.sliceString(start, at);
  const lead = doc.sliceString(Math.max(0, start - BEFORE_CHARS), start);
  return { at, text, before: lead + text, headingPath: headingPathAt(state, start) };
}

export interface DocTarget extends Target {
  /** Longer than the cap: the caller asks for a selection instead. */
  capped: boolean;
}

/** The selection, or else the whole document. */
export function docTarget(state: EditorState): DocTarget {
  const { from, to, empty } = state.selection.main;
  const [a, b] = empty ? [0, state.doc.length] : [from, to];
  const text = state.doc.sliceString(a, b);
  return { from: a, to: b, text, headingPath: [], capped: text.length > DOC_CAP };
}

export const payloadOf = (p: Partial<AiPayload>): AiPayload => ({ text: '', headingPath: [], before: '', language: '', question: '', ...p });

/**
 * The text a request carries, as the model is given it (the same blocks `user_message` in prompts.rs builds, without
 * its tags): this is what the first-use card shows, so what the user agrees to is what leaves.
 */
export function sendPreview(action: AiAction, p: AiPayload): string {
  const section = p.headingPath.length ? `Section: ${p.headingPath.join(' > ')}\n\n` : '';
  if (action === 'continue' || action === 'ghost') return section + (p.before === '' ? p.text : p.before);
  if (action === 'ask') return `${section}${p.question.trim()}\n\n${p.text}`;
  return section + p.text;
}

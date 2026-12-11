// Markdown editing commands as CodeMirror StateCommands: no DOM, each one a single transaction (one undo
// step). The ribbon, shortcuts and palette reach them through the commands in `commands/builtin`.
import { ensureSyntaxTree } from '@codemirror/language';
import { deleteMarkupBackward, insertNewlineContinueMarkupCommand } from '@codemirror/lang-markdown';
import { indentLess, indentMore } from '@codemirror/commands';
import {
  EditorSelection,
  EditorState,
  type ChangeSpec,
  type SelectionRange,
  type StateCommand,
  type Text,
} from '@codemirror/state';
import type { KeyBinding } from '@codemirror/view';
import { tableNext, tablePrev } from './tables';

export type InlineMark = '**' | '*' | '~~' | '`' | '==' | '^' | '~';
export type ListKind = 'bullet' | 'ordered' | 'task';

const USER_EVENT = 'input.format';

// --- Inline marks -------------------------------------------------------------------------------

const wordAt = (state: EditorState, pos: number): { from: number; to: number } | null => {
  const w = state.wordAt(pos);
  return w && w.from < w.to ? { from: w.from, to: w.to } : null;
};

const isStar = (mark: InlineMark) => mark === '*' || mark === '**';

function runBefore(doc: Text, pos: number, ch: string): number {
  let n = 0;
  while (pos - n > 0 && doc.sliceString(pos - n - 1, pos - n) === ch) n++;
  return n;
}
function runAfter(doc: Text, pos: number, ch: string): number {
  let n = 0;
  while (pos + n < doc.length && doc.sliceString(pos + n, pos + n + 1) === ch) n++;
  return n;
}

/** Do `l` and `r` leading and trailing mark characters make `mark` (and not just a longer mark)? */
function runsMake(mark: InlineMark, l: number, r: number): boolean {
  const n = Math.min(l, r);
  return mark === '*' ? n % 2 === 1 : mark === '**' ? n >= 2 : true;
}

/** `from..to` is wrapped by `mark` inside itself, outside itself, or not at all. */
function wrapping(doc: Text, mark: InlineMark, from: number, to: number): 'inside' | 'outside' | null {
  const m = mark.length;
  const text = doc.sliceString(from, to);
  if (isStar(mark)) {
    const lead = /^\*+/.exec(text)?.[0].length ?? 0;
    const trail = /\*+$/.exec(text)?.[0].length ?? 0;
    const core = text.slice(lead, text.length - trail);
    if (lead && trail && lead < text.length && !core.includes('*') && runsMake(mark, lead, trail)) return 'inside';
    if (runsMake(mark, runBefore(doc, from, '*'), runAfter(doc, to, '*')) && runBefore(doc, from, '*') && runAfter(doc, to, '*')) return 'outside';
    return null;
  }
  // A single ~ inside ~~strike~~ is no subscript: the run must be exactly one character.
  const single = mark === '~' || mark === '^';
  if (text.length >= 2 * m && text.startsWith(mark) && text.endsWith(mark) && !text.slice(m, text.length - m).includes(mark) && !(single && (text[1] === mark || text[text.length - 2] === mark))) return 'inside';
  if (single && (runBefore(doc, from, mark) !== 1 || runAfter(doc, to, mark) !== 1)) return null;
  if (doc.sliceString(from - m, from) === mark && doc.sliceString(to, to + m) === mark) return 'outside';
  return null;
}

function toggleRange(state: EditorState, range: SelectionRange, mark: InlineMark) {
  const doc = state.doc;
  const m = mark.length;
  let from = range.from;
  let to = range.to;
  let caret: number | null = null;
  if (range.empty) {
    const w = wordAt(state, range.head);
    if (!w) {
      const pos = range.head;
      if (doc.sliceString(pos - m, pos) === mark && doc.sliceString(pos, pos + m) === mark) {
        return { changes: { from: pos - m, to: pos + m }, range: EditorSelection.cursor(pos - m) };
      }
      return { changes: { from: pos, insert: mark + mark }, range: EditorSelection.cursor(pos + m) };
    }
    from = w.from;
    to = w.to;
    caret = range.head;
  } else {
    while (from < to && /\s/.test(doc.sliceString(from, from + 1))) from++;
    while (to > from && /\s/.test(doc.sliceString(to - 1, to))) to--;
    if (from === to) return { changes: { from: range.head, insert: mark + mark }, range: EditorSelection.cursor(range.head + m) };
  }
  const where = wrapping(doc, mark, from, to);
  const select = (a: number, b: number) => (caret !== null ? EditorSelection.cursor(caret + (a - from)) : EditorSelection.range(a, b));
  if (where === 'inside') {
    return {
      changes: [
        { from, to: from + m },
        { from: to - m, to },
      ],
      range: caret !== null ? EditorSelection.cursor(Math.max(from, caret - m)) : EditorSelection.range(from, to - 2 * m),
    };
  }
  if (where === 'outside') {
    return {
      changes: [
        { from: from - m, to: from },
        { from: to, to: to + m },
      ],
      range: caret !== null ? EditorSelection.cursor(caret - m) : EditorSelection.range(from - m, to - m),
    };
  }
  if (caret === null) {
    // Marks of the same kind already inside are dropped, so the result never nests them.
    const text = doc.sliceString(from, to);
    const inner = stripMark(text, mark);
    if (inner !== text) {
      return { changes: { from, to, insert: mark + inner + mark }, range: EditorSelection.range(from + m, from + m + inner.length) };
    }
  }
  return {
    changes: [
      { from, insert: mark },
      { from: to, insert: mark },
    ],
    range: select(from + m, to + m),
  };
}

function stripMark(text: string, mark: InlineMark): string {
  if (mark === '**') return text.replace(/\*\*/g, '');
  if (mark === '*') return text.replace(/(?<!\*)\*(?!\*)/g, '');
  // A lone ~ is a subscript mark; the pairs of ~~ are strikethrough and stay.
  if (mark === '~') return text.replace(/(?<!~)~(?!~)/g, '');
  return text.split(mark).join('');
}

/** Wrap the selection (or the word at the caret) in `mark`, or unwrap it when it is already wrapped. */
export function toggleInline(mark: InlineMark): StateCommand {
  return ({ state, dispatch }) => {
    dispatch(state.update(state.changeByRange((range) => toggleRange(state, range, mark)), { userEvent: USER_EVENT, scrollIntoView: true }));
    return true;
  };
}

const CLEAR_PATTERNS: Array<[RegExp, string]> = [
  [/(\*{1,3})(?=\S)([\s\S]*?\S)\1/g, '$2'],
  [/(~~)(?=\S)([\s\S]*?\S)\1/g, '$2'],
  [/(==)(?=\S)([\s\S]*?\S)\1/g, '$2'],
  [/(\^)(?=\S)([^^\n]*?\S)\1/g, '$2'],
  [/(?<!~)(~)(?=[^\s~])([^~\n]*?[^\s~])\1(?!~)/g, '$2'],
  [/(?<!\w)(_{1,3})(?=\S)([\s\S]*?\S)\1(?!\w)/g, '$2'],
  [/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, '$2'],
];
const MARK_CHAR = /[*~=`_^]/;

/** Remove the inline marks (bold, italic, strikethrough, highlight, code) from the selection or word. */
export const clearFormatting: StateCommand = ({ state, dispatch }) => {
  const doc = state.doc;
  dispatch(
    state.update(
      state.changeByRange((range) => {
        let from = range.from;
        let to = range.to;
        if (range.empty) {
          const w = wordAt(state, range.head);
          if (!w) return { range };
          from = w.from;
          to = w.to;
        }
        while (from > 0 && to < doc.length && MARK_CHAR.test(doc.sliceString(from - 1, from)) && MARK_CHAR.test(doc.sliceString(to, to + 1))) {
          from--;
          to++;
        }
        const text = doc.sliceString(from, to);
        let out = text;
        for (const [re, rep] of CLEAR_PATTERNS) out = out.replace(re, rep);
        if (out === text) return { range };
        // The caret keeps its place among the characters that stay.
        const kept = text.slice(0, range.head - from).replace(/[*~=`_^]/g, '').length;
        const caret = range.empty ? Math.min(from + out.length, from + kept) : null;
        return {
          changes: { from, to, insert: out },
          range: caret !== null ? EditorSelection.cursor(caret) : EditorSelection.range(from, from + out.length),
        };
      }),
      { userEvent: USER_EVENT, scrollIntoView: true },
    ),
  );
  return true;
};

// --- Line based commands --------------------------------------------------------------------------

interface LineInfo {
  from: number;
  to: number;
  text: string;
  number: number;
}

/** The distinct lines the selection touches (a range ending at the start of a line does not include it). */
function selectedLines(state: EditorState): LineInfo[] {
  const out: LineInfo[] = [];
  let last = 0;
  for (const r of state.selection.ranges) {
    const first = state.doc.lineAt(r.from).number;
    let end = state.doc.lineAt(r.to).number;
    if (!r.empty && end > first && state.doc.line(end).from === r.to) end--;
    for (let n = Math.max(first, last + 1); n <= end; n++) {
      const l = state.doc.line(n);
      out.push({ from: l.from, to: l.to, text: l.text, number: n });
      last = n;
    }
  }
  return out;
}

function applyChanges(state: EditorState, dispatch: (tr: ReturnType<EditorState['update']>) => void, specs: ChangeSpec[]): boolean {
  const changes = state.changes(specs);
  dispatch(
    state.update({
      changes,
      selection: EditorSelection.create(state.selection.ranges.map((r) => (r.empty ? EditorSelection.cursor(changes.mapPos(r.head, 1)) : r.map(changes, 1))), state.selection.mainIndex),
      userEvent: USER_EVENT,
      scrollIntoView: true,
    }),
  );
  return true;
}

const ATX = /^ {0,3}#{1,6}(?:[ \t]+|$)/;
const blank = (text: string) => !/\S/.test(text);

/** Set the heading level of every selected line; 0 makes them paragraphs. Setext headings become ATX. */
export function setHeading(level: 0 | 1 | 2 | 3 | 4 | 5 | 6): StateCommand {
  return ({ state, dispatch }) => {
    const lines = selectedLines(state);
    const prefix = level > 0 ? '#'.repeat(level) + ' ' : '';
    const tree = ensureSyntaxTree(state, state.doc.length, 50);
    const specs: ChangeSpec[] = [];
    let doneTo = -1;
    for (const line of lines) {
      if (line.from <= doneTo) continue;
      if (lines.length > 1 && blank(line.text)) continue;
      let node = tree?.resolveInner(line.from, 1) ?? null;
      while (node && !node.name.startsWith('SetextHeading')) node = node.parent;
      if (node) {
        const parts = state.doc.sliceString(node.from, node.to).split(/\r?\n/);
        parts.pop();
        specs.push({ from: node.from, to: node.to, insert: prefix + parts.map((p) => p.trim()).join(' ') });
        doneTo = node.to;
        continue;
      }
      const m = ATX.exec(line.text);
      const cut = m ? m[0].length : 0;
      if (!m && level === 0) continue;
      specs.push({ from: line.from, to: line.from + cut, insert: prefix });
    }
    if (specs.length === 0) return true;
    return applyChanges(state, dispatch, specs);
  };
}

// Lists ----------------------------------------------------------------------------------------------

const LIST_ITEM = /^(\s*)(?:([-*+])|(\d{1,9})([.)]))(?:[ \t]+|$)/;
const CHECKBOX = /^\[[ xX]\](?:[ \t]+|$)/;

interface ListLine {
  indent: number;
  kind: ListKind;
  bullet: string;
  num: number;
  delim: string;
  /** Offset in the line where the marker (and checkbox) starts and ends. */
  start: number;
  end: number;
  /** Offset where the item's content starts, for nesting under it. */
  content: number;
}

function parseListLine(text: string): ListLine | null {
  const m = LIST_ITEM.exec(text);
  if (!m) return null;
  const start = m[1]!.length;
  let end = m[0].length;
  let kind: ListKind = m[2] ? 'bullet' : 'ordered';
  const content = end;
  if (m[2]) {
    const box = CHECKBOX.exec(text.slice(end));
    if (box) {
      kind = 'task';
      end += box[0].length;
    }
  }
  return { indent: start, kind, bullet: m[2] ?? '-', num: m[3] ? Number(m[3]) : 0, delim: m[4] ?? '.', start, end, content };
}

/** Make the selected lines list items of `kind`, convert them from another kind, or remove the markers. */
export function toggleList(kind: ListKind): StateCommand {
  return ({ state, dispatch }) => {
    const all = selectedLines(state);
    const lines = all.length > 1 ? all.filter((l) => !blank(l.text)) : all;
    if (lines.length === 0) return true;
    const parsed = lines.map((l) => ({ l, p: parseListLine(l.text) }));
    const removing = parsed.every(({ p }) => p?.kind === kind);
    const specs: ChangeSpec[] = [];
    const counters = new Map<number, number>();
    const first = parsed[0]!.p;
    const startNumber = first?.kind === 'ordered' ? first.num : 1;
    for (const { l, p } of parsed) {
      const indent = p ? p.start : /^\s*/.exec(l.text)![0].length;
      const from = l.from + indent;
      const to = l.from + (p ? p.end : indent);
      if (removing) {
        specs.push({ from, to });
        continue;
      }
      let marker: string;
      if (kind === 'ordered') {
        for (const k of [...counters.keys()]) if (k > indent) counters.delete(k);
        const n = counters.has(indent) ? counters.get(indent)! + 1 : counters.size === 0 ? startNumber : 1;
        counters.set(indent, n);
        marker = `${n}${p?.kind === 'ordered' ? p.delim : '.'} `;
      } else {
        marker = `${p && p.kind !== 'ordered' ? p.bullet : '-'} ${kind === 'task' ? '[ ] ' : ''}`;
        if (p?.kind === kind) continue;
        // A task item keeps its own checkbox state when it stays a task; the cases above cover the rest.
      }
      if (state.doc.sliceString(from, to) !== marker) specs.push({ from, to, insert: marker });
    }
    return specs.length === 0 ? true : applyChanges(state, dispatch, specs);
  };
}

/** The nearest list item above `line` that is indented no more than `max` columns (null at the first one). */
function listAbove(state: EditorState, line: number, test: (p: ListLine) => boolean): ListLine | null {
  for (let n = line - 1; n >= 1 && n > line - 500; n--) {
    const text = state.doc.line(n).text;
    if (blank(text)) continue;
    const p = parseListLine(text);
    if (p && test(p)) return p;
    if (!p && !/^\s/.test(text)) return null;
  }
  return null;
}

/** Nest the selected list items one level under the item above. False when no selected line is a list item. */
export const indentList: StateCommand = ({ state, dispatch }) => {
  const items = selectedLines(state).filter((l) => parseListLine(l.text));
  if (items.length === 0) return false;
  const specs: ChangeSpec[] = items.map((l) => {
    const cur = parseListLine(l.text)!;
    const sibling = listAbove(state, l.number, (p) => p.indent <= cur.indent);
    const unit = sibling && sibling.indent === cur.indent ? Math.max(2, sibling.content - sibling.start) : 2;
    return { from: l.from, insert: ' '.repeat(unit) };
  });
  return applyChanges(state, dispatch, specs);
};

/** Lift the selected list items one level, to the indent of their parent. False when none can move. */
export const outdentList: StateCommand = ({ state, dispatch }) => {
  const items = selectedLines(state).filter((l) => parseListLine(l.text));
  const specs: ChangeSpec[] = [];
  for (const l of items) {
    const cur = parseListLine(l.text)!;
    if (cur.indent === 0) continue;
    const parent = listAbove(state, l.number, (p) => p.indent < cur.indent);
    const target = parent ? parent.indent : 0;
    specs.push({ from: l.from + target, to: l.from + cur.indent });
  }
  return specs.length === 0 ? false : applyChanges(state, dispatch, specs);
};

/** Add `> ` to the selected lines, or take it off when every one has it. */
export const toggleBlockquote: StateCommand = ({ state, dispatch }) => {
  const all = selectedLines(state);
  const lines = all.length > 1 ? all.filter((l) => !blank(l.text)) : all;
  if (lines.length === 0) return true;
  const quote = /^( {0,3})>[ ]?/;
  const removing = lines.every((l) => quote.test(l.text));
  const specs: ChangeSpec[] = lines.map((l) => {
    if (!removing) return { from: l.from, insert: '> ' };
    const m = quote.exec(l.text)!;
    return { from: l.from + m[1]!.length, to: l.from + m[0].length };
  });
  return applyChanges(state, dispatch, specs);
};

// --- Links and blocks -------------------------------------------------------------------------------

export const URL_RE = /^(?:https?:\/\/|mailto:)\S+$/i;

/** `[selection](|)`, or `[|](url)` when the selection is a URL, or a placeholder away from words. */
export const insertLink: StateCommand = ({ state, dispatch }) => {
  dispatch(
    state.update(
      state.changeByRange((range) => {
        let { from, to } = range;
        if (range.empty) {
          const w = wordAt(state, range.head);
          if (!w) return { changes: { from, insert: '[](url)' }, range: EditorSelection.cursor(from + 1) };
          from = w.from;
          to = w.to;
        }
        const text = state.doc.sliceString(from, to);
        if (URL_RE.test(text.trim())) {
          return { changes: [{ from, insert: '[](' }, { from: to, insert: ')' }], range: EditorSelection.cursor(from + 1) };
        }
        return { changes: [{ from, insert: '[' }, { from: to, insert: ']()' }], range: EditorSelection.cursor(to + 3) };
      }),
      { userEvent: USER_EVENT, scrollIntoView: true },
    ),
  );
  return true;
};

/** A fenced code block: around the selected lines, or an empty one with the caret inside. */
export function insertCodeBlock(language = ''): StateCommand {
  return ({ state, dispatch }) => {
    const { doc } = state;
    const sel = state.selection.main;
    const a = doc.lineAt(sel.from);
    const b = doc.lineAt(sel.empty || sel.to === doc.lineAt(sel.to).from ? sel.from : sel.to);
    const last = !sel.empty && sel.to === doc.lineAt(sel.to).from && sel.to > sel.from ? doc.lineAt(sel.to - 1) : b;
    if (!sel.empty && a.text.trim() + doc.sliceString(a.to, last.to).trim() !== '') {
      const body = doc.sliceString(a.from, last.to);
      const longest = Math.max(0, ...(body.match(/^[ \t]*`{3,}/gm) ?? []).map((s) => s.trim().length));
      const fence = '`'.repeat(Math.max(3, longest + 1));
      const open = fence + language + '\n';
      dispatch(
        state.update({
          changes: { from: a.from, to: last.to, insert: open + body + '\n' + fence },
          selection: EditorSelection.cursor(a.from + open.length + body.length),
          userEvent: USER_EVENT,
          scrollIntoView: true,
        }),
      );
      return true;
    }
    const fence = '```' + language + '\n\n```';
    const line = doc.lineAt(sel.head);
    const lead = line.text.trim() ? '\n' : '';
    const at = line.text.trim() ? line.to : line.from;
    const caret = at + lead.length + 3 + language.length + 1;
    dispatch(
      state.update({
        changes: { from: at, to: line.text.trim() ? at : line.to, insert: lead + fence },
        selection: EditorSelection.cursor(caret),
        userEvent: USER_EVENT,
        scrollIntoView: true,
      }),
    );
    return true;
  };
}

/** `---` on its own, with blank lines around it so the line above is not read as a heading. */
export const insertHorizontalRule: StateCommand = ({ state, dispatch }) => {
  const { doc } = state;
  const line = doc.lineAt(state.selection.main.head);
  let at: number;
  let insert: string;
  if (line.text.trim()) {
    at = line.to;
    insert = '\n\n---\n';
  } else {
    at = line.from;
    insert = (line.number > 1 && doc.line(line.number - 1).text.trim() ? '\n' : '') + '---\n';
  }
  dispatch(
    state.update({
      changes: { from: at, to: line.text.trim() ? at : line.to, insert },
      selection: EditorSelection.cursor(at + insert.length),
      userEvent: USER_EVENT,
      scrollIntoView: true,
    }),
  );
  return true;
};

// --- Renumbering ------------------------------------------------------------------------------------

const ORDERED = /^(\s*)(\d{1,9})([.)])(?:[ \t]|$)/;

interface Item {
  line: number;
  num: number;
}

/** The items at one indent level of the ordered list holding line `n`, scanning over children and blanks. */
function orderedItems(doc: Text, n: number): { indent: number; items: Item[] } | null {
  const m = ORDERED.exec(doc.line(n).text);
  if (!m) return null;
  const indent = m[1]!.length;
  const items: Item[] = [];
  const read = (i: number): 'item' | 'pass' | 'stop' => {
    const text = doc.line(i).text;
    if (blank(text)) return 'pass';
    const o = ORDERED.exec(text);
    if (o && o[1]!.length === indent) return 'item';
    return /^\s*/.exec(text)![0].length > indent ? 'pass' : 'stop';
  };
  let lo = n;
  for (let i = n - 1; i >= 1; i--) {
    const r = read(i);
    if (r === 'stop') break;
    if (r === 'item') lo = i;
  }
  let hi = n;
  for (let i = n + 1; i <= doc.lines; i++) {
    const r = read(i);
    if (r === 'stop') break;
    if (r === 'item') hi = i;
  }
  for (let i = lo; i <= hi; i++) {
    const o = ORDERED.exec(doc.line(i).text);
    if (o && o[1]!.length === indent) items.push({ line: i, num: Number(o[2]) });
  }
  return { indent, items };
}

/**
 * After lines are deleted from an ordered list whose numbers ran 1, 2, 3 (or from any start), the items
 * that remain are numbered again. Lists that were not sequential, and undo, redo and outside changes,
 * are left alone.
 */
export const renumberOnDelete = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || tr.isUserEvent('undo') || tr.isUserEvent('redo') || tr.isUserEvent('external')) return tr;
  const before = tr.startState.doc;
  const after = tr.newDoc;
  if (after.lines >= before.lines) return tr;
  const specs: ChangeSpec[] = [];
  const seen = new Set<string>();
  tr.changes.iterChangedRanges((fromA, toA, fromB) => {
    const l1 = before.lineAt(fromA).number;
    const l2 = before.lineAt(toA).number;
    for (let n = l1; n <= l2; n++) {
      const list = orderedItems(before, n);
      if (!list) continue;
      const key = `${list.indent}:${list.items[0]!.line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const start = list.items[0]!.num;
      if (!list.items.every((it, i) => it.num === start + i)) continue;
      const anchor = after.lineAt(fromB).number;
      const at = [anchor, anchor - 1, anchor + 1].find((k) => {
        if (k < 1 || k > after.lines) return false;
        const o = ORDERED.exec(after.line(k).text);
        return o !== null && o[1]!.length === list.indent;
      });
      if (at === undefined) continue;
      const now = orderedItems(after, at);
      if (!now) continue;
      now.items.forEach((it, i) => {
        if (it.num === start + i) return;
        const line = after.line(it.line);
        const m = ORDERED.exec(line.text)!;
        const from = line.from + m[1]!.length;
        specs.push({ from, to: from + m[2]!.length, insert: String(start + i) });
      });
    }
  });
  return specs.length ? [tr, { changes: specs, sequential: true }] : tr;
});

// --- Keys handled inside the editor ----------------------------------------------------------------

type Run = (view: { state: EditorState; dispatch: (tr: ReturnType<EditorState['update']>) => void }) => boolean;
const editable =
  (run: Run): Run =>
  (view) =>
    !view.state.readOnly && run(view);

/** Enter in a list or quote continues it; Enter on an empty item ends the list at once (not after a blank line). */
export const continueMarkup: StateCommand = insertNewlineContinueMarkupCommand({ nonTightLists: false });

/**
 * Enter, Backspace, Tab and Shift-Tab. Everything else is an app shortcut, handled above the editor.
 * Escape then Tab still moves focus out: CodeMirror checks that before the key bindings.
 */
export const markdownKeymap: KeyBinding[] = [
  { key: 'Enter', run: editable(continueMarkup) as KeyBinding['run'] },
  { key: 'Backspace', run: editable(deleteMarkupBackward) as KeyBinding['run'] },
  { key: 'Tab', run: editable((v) => tableNext(v) || indentList(v) || indentMore(v)) as KeyBinding['run'] },
  { key: 'Shift-Tab', run: editable((v) => tablePrev(v) || outdentList(v) || indentLess(v)) as KeyBinding['run'] },
];

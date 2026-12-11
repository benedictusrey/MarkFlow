// What the Insert tab and the callout menu write: footnotes, anchors, front matter, blocks, alerts. Pure
// StateCommands, one transaction each (one undo step).
import { EditorSelection, type EditorState, type StateCommand, type TransactionSpec } from '@codemirror/state';
import { findToc, tocBlock } from './toc';

const USER_EVENT = 'input.format';

/** The GitHub heading slug: lower case, punctuation gone, spaces to hyphens. */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

// ---- Blocks on their own paragraph --------------------------------------------------------------------

/** Where and how to put `block` on a paragraph of its own at the caret: the change, and where the block starts. */
function blockAt(state: EditorState, block: string): { from: number; to: number; insert: string; start: number } {
  const { doc } = state;
  const line = doc.lineAt(state.selection.main.head);
  if (line.text.trim()) {
    const insert = `\n\n${block}\n`;
    return { from: line.to, to: line.to, insert, start: line.to + 2 };
  }
  const lead = line.number > 1 && doc.line(line.number - 1).text.trim() ? '\n' : '';
  return { from: line.from, to: line.to, insert: `${lead}${block}\n`, start: line.from + lead.length };
}

/** A block command: `caret` says where the selection goes, as offsets into `block`. */
function block(text: string, caret: { from: number; to?: number }): StateCommand {
  return ({ state, dispatch }) => {
    const b = blockAt(state, text);
    dispatch(
      state.update({
        changes: { from: b.from, to: b.to, insert: b.insert },
        selection: EditorSelection.single(b.start + caret.from, b.start + (caret.to ?? caret.from)),
        userEvent: USER_EVENT,
        scrollIntoView: true,
      }),
    );
    return true;
  };
}

/** Put `text` over the selection (or at the caret), the caret after it. */
export const insertAtCaret =
  (text: string): StateCommand =>
  ({ state, dispatch }) => {
    dispatch(state.update(state.replaceSelection(text), { userEvent: USER_EVENT, scrollIntoView: true }));
    return true;
  };

/** Wrap the selection in `open` and `close` (the selection stays on the text), or leave the caret between them. */
function wrap(open: string, close: string): StateCommand {
  return ({ state, dispatch }) => {
    dispatch(
      state.update(
        state.changeByRange((r) => ({
          changes: [
            { from: r.from, insert: open },
            { from: r.to, insert: close },
          ],
          range: EditorSelection.range(r.from + open.length, r.to + open.length),
        })),
        { userEvent: USER_EVENT, scrollIntoView: true },
      ),
    );
    return true;
  };
}

export const insertComment: StateCommand = wrap('<!-- ', ' -->');
export const insertMathInline: StateCommand = wrap('$', '$');

export const insertMathBlock: StateCommand = ({ state, dispatch }) => {
  const sel = state.selection.main;
  if (sel.empty) return block('$$\n\n$$', { from: 3 })({ state, dispatch });
  dispatch(
    state.update({
      changes: [
        { from: sel.from, insert: '$$\n' },
        { from: sel.to, insert: '\n$$' },
      ],
      selection: EditorSelection.range(sel.from + 3, sel.to + 3),
      userEvent: USER_EVENT,
      scrollIntoView: true,
    }),
  );
  return true;
};

export const insertDetails: StateCommand = ({ state, dispatch }) => {
  const sel = state.selection.main;
  const head = '<details>\n<summary>Summary</summary>\n\n';
  const word = 'Summary';
  const at = '<details>\n<summary>'.length;
  if (sel.empty) return block(`${head}</details>`, { from: at, to: at + word.length })({ state, dispatch });
  dispatch(
    state.update({
      changes: [
        { from: sel.from, insert: head },
        { from: sel.to, insert: '\n\n</details>' },
      ],
      selection: EditorSelection.single(sel.from + at, sel.from + at + word.length),
      userEvent: USER_EVENT,
      scrollIntoView: true,
    }),
  );
  return true;
};

/** Starter diagrams for the Mermaid menu. */
export const MERMAID_TEMPLATES = {
  flowchart: 'flowchart TD\n  A[Start] --> B{Decision}\n  B -- Yes --> C[Do it]\n  B -- No --> D[Skip it]\n  C --> E[End]\n  D --> E',
  sequence: 'sequenceDiagram\n  participant A as Alice\n  participant B as Bob\n  A->>B: Hello Bob\n  B-->>A: Hello Alice',
  gantt: 'gantt\n  title Plan\n  dateFormat YYYY-MM-DD\n  section Work\n  Design :a1, 2026-01-05, 7d\n  Build  :after a1, 10d',
  class: 'classDiagram\n  class Animal {\n    +String name\n    +speak()\n  }\n  class Dog\n  Animal <|-- Dog',
} as const;

export function insertMermaid(kind: keyof typeof MERMAID_TEMPLATES): StateCommand {
  const head = '```mermaid\n';
  const body = MERMAID_TEMPLATES[kind];
  return block(`${head}${body}\n\`\`\``, { from: head.length, to: head.length + body.length });
}

// ---- Front matter, footnotes, anchors -------------------------------------------------------------------

const FRONT_MATTER = /^(---|\+\+\+)[ \t]*\r?\n[\s\S]*?\r?\n\1[ \t]*(?:\r?\n|$)/;

export const insertFrontMatter: StateCommand = ({ state, dispatch }) => {
  const text = state.doc.toString();
  if (FRONT_MATTER.test(text)) {
    dispatch(state.update({ selection: EditorSelection.cursor(state.doc.line(2).from), scrollIntoView: true, userEvent: 'select' }));
    return true;
  }
  const insert = '---\ntitle: \n---\n\n';
  dispatch(
    state.update({
      changes: { from: 0, insert },
      selection: EditorSelection.cursor('---\ntitle: '.length),
      userEvent: USER_EVENT,
      scrollIntoView: true,
    }),
  );
  return true;
};

const DEFINITION = /^\[\^[^\]]+\]:/;

/** `[^n]` at the caret and its definition at the end of the document, the caret in the definition. */
export const insertFootnote: StateCommand = ({ state, dispatch }) => {
  const { doc } = state;
  const text = doc.toString();
  let n = 0;
  for (const m of text.matchAll(/\[\^(\d+)\]/g)) n = Math.max(n, Number(m[1]));
  n++;
  const ref = `[^${n}]`;
  const def = `${ref}: `;
  const last = doc.line(doc.lines);
  const endsWithBlank = text.endsWith('\n\n');
  const afterDefinition = DEFINITION.test(last.text.trim() === '' && doc.lines > 1 ? doc.line(doc.lines - 1).text : last.text);
  const sep = text.length === 0 ? '' : endsWithBlank ? '' : text.endsWith('\n') ? (afterDefinition ? '' : '\n') : afterDefinition ? '\n' : '\n\n';
  const head = state.selection.main.head;
  const length = doc.length + ref.length + sep.length + def.length;
  dispatch(
    state.update({
      changes: [
        { from: head, insert: ref },
        { from: doc.length, insert: sep + def },
      ],
      selection: EditorSelection.cursor(length),
      userEvent: USER_EVENT,
      scrollIntoView: true,
    }),
  );
  return true;
};

/** `<a id="slug"></a>` before the selection, the slug taken from the selected text. */
export const insertBookmark: StateCommand = ({ state, dispatch }) => {
  const sel = state.selection.main;
  const slug = slugify(state.sliceDoc(sel.from, sel.to).split('\n')[0] ?? '');
  const id = slug || 'bookmark';
  const anchor = `<a id="${id}"></a>`;
  const idFrom = sel.from + '<a id="'.length;
  dispatch(
    state.update({
      changes: { from: sel.from, insert: anchor },
      selection: slug ? EditorSelection.range(sel.from + anchor.length, sel.to + anchor.length) : EditorSelection.range(idFrom, idFrom + id.length),
      userEvent: USER_EVENT,
      scrollIntoView: true,
    }),
  );
  return true;
};

/** `[text](#slug)` over the selection. */
export const insertHeadingLink = (text: string, slug: string): StateCommand =>
  insertAtCaret(`[${text.replace(/([[\]])/g, '\\$1')}](#${slug})`);

// ---- Callouts -------------------------------------------------------------------------------------------

export type CalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';
const ALERT_HEAD = /^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*$/i;

/** A GitHub alert: the selected lines quoted under `> [!KIND]`, or the kind of the alert the caret is in changed. */
export function insertCallout(kind: CalloutKind): StateCommand {
  const head = `> [!${kind.toUpperCase()}]`;
  return ({ state, dispatch }) => {
    const { doc } = state;
    const sel = state.selection.main;
    // Inside an alert already: only its kind changes.
    for (let n = doc.lineAt(sel.head).number; n >= 1 && doc.line(n).text.trimStart().startsWith('>'); n--) {
      const line = doc.line(n);
      if (ALERT_HEAD.test(line.text.trim())) {
        dispatch(state.update({ changes: { from: line.from, to: line.to, insert: head }, userEvent: USER_EVENT, scrollIntoView: true }));
        return true;
      }
    }
    const first = doc.lineAt(sel.from);
    let last = doc.lineAt(sel.to);
    if (!sel.empty && last.number > first.number && last.from === sel.to) last = doc.line(last.number - 1);
    if (sel.empty && !first.text.trim()) {
      dispatch(
        state.update({
          changes: { from: first.from, to: first.to, insert: `${head}\n> ` },
          selection: EditorSelection.cursor(first.from + head.length + 3),
          userEvent: USER_EVENT,
          scrollIntoView: true,
        }),
      );
      return true;
    }
    const lines: string[] = [];
    for (let n = first.number; n <= last.number; n++) {
      const text = doc.line(n).text;
      lines.push(/^\s*>/.test(text) ? text : `> ${text}`);
    }
    const insert = `${head}\n${lines.join('\n')}`;
    dispatch(
      state.update({
        changes: { from: first.from, to: last.to, insert },
        selection: EditorSelection.cursor(first.from + insert.length),
        userEvent: USER_EVENT,
        scrollIntoView: true,
      }),
    );
    return true;
  };
}

// ---- Table of contents ----------------------------------------------------------------------------------

/** The marker block holding `list`: replaces the one in the document, or goes on its own paragraph at the caret. */
export function insertToc(list: string): StateCommand {
  return ({ state, dispatch }) => {
    const text = state.doc.toString();
    const found = findToc(text);
    const blockText = tocBlock(list);
    if (found) {
      dispatch(state.update({ changes: { from: found.from, to: found.to, insert: blockText }, userEvent: USER_EVENT, scrollIntoView: true }));
      return true;
    }
    const b = blockAt(state, blockText);
    const spec: TransactionSpec = {
      changes: { from: b.from, to: b.to, insert: b.insert },
      selection: EditorSelection.cursor(b.from + b.insert.length),
      userEvent: USER_EVENT,
      scrollIntoView: true,
    };
    dispatch(state.update(spec));
    return true;
  };
}

// Helpers for tests of StateCommands: build a state from text with selection markers and run a command on it.
// `|` is a caret; `«` and `»` enclose a selection (anchor first).
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState, type Extension, type StateCommand } from '@codemirror/state';

export function make(spec: string, extra: Extension[] = []): EditorState {
  let doc = spec;
  let sel: EditorSelection | undefined;
  const open = spec.indexOf('«');
  if (open >= 0) {
    const close = spec.indexOf('»');
    const text = spec.slice(0, open) + spec.slice(open + 1, close) + spec.slice(close + 1);
    doc = text;
    sel = EditorSelection.single(open, close - 1);
  } else {
    // `‸` is a caret too, for text that has pipes in it (tables).
    const caret = spec.includes('‸') ? spec.indexOf('‸') : spec.indexOf('|');
    if (caret >= 0) {
      doc = spec.slice(0, caret) + spec.slice(caret + 1);
      sel = EditorSelection.single(caret);
    }
  }
  return EditorState.create({
    doc,
    selection: sel,
    extensions: [markdown({ base: markdownLanguage }), EditorState.allowMultipleSelections.of(true), extra],
  });
}

/** Run `cmd`; `state` is the state afterwards (unchanged when the command declined). */
export function exec(state: EditorState, cmd: StateCommand): { ok: boolean; state: EditorState; transactions: number } {
  let next = state;
  let transactions = 0;
  const ok = cmd({
    state,
    dispatch: (tr) => {
      transactions++;
      next = tr.state;
    },
  });
  return { ok, state: next, transactions };
}

/** The document with the main selection written back as markers. */
export function show(state: EditorState, caret = '|'): string {
  const { from, to, empty } = state.selection.main;
  const t = state.doc.toString();
  return empty ? t.slice(0, from) + caret + t.slice(from) : t.slice(0, from) + '«' + t.slice(from, to) + '»' + t.slice(to);
}

/** make + exec + show in one go. */
export function run(spec: string, cmd: StateCommand, extra: Extension[] = []): string {
  return show(exec(make(spec, extra), cmd).state);
}

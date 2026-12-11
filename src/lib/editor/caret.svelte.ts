// Where the caret is, for the status bar. Written by the editor after the keystroke has painted, never during it.
import type { EditorView } from '@codemirror/view';

export const caret = $state({ line: 1, col: 1 });

/** Read the caret position from a view. Cheap: one line lookup in the document tree. */
export function readCaret(view: EditorView): void {
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  if (caret.line !== line.number) caret.line = line.number;
  const col = head - line.from + 1;
  if (caret.col !== col) caret.col = col;
}

/** Follow `view`: the position is read at most once per frame. Returns a function that stops following. */
export function followCaret(view: EditorView, subscribe: (cb: () => void) => () => void): () => void {
  let frame = 0;
  const off = subscribe(() => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      readCaret(view);
    });
  });
  readCaret(view);
  return () => {
    off();
    cancelAnimationFrame(frame);
  };
}

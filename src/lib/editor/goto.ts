// Go to line: put the caret at the start of a line and bring it into view.
import { EditorView } from '@codemirror/view';

/** Lines are numbered from 1; a number outside the document is moved to the nearest line. Returns the line used. */
export function goToLine(view: EditorView, line: number): number {
  const doc = view.state.doc;
  const n = Math.min(doc.lines, Math.max(1, Math.floor(Number.isFinite(line) ? line : 1)));
  const pos = doc.line(n).from;
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }), userEvent: 'select' });
  return n;
}

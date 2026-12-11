// Focus mode and typewriter scrolling: two editor extensions switched by compartments, so turning them on or
// off never rebuilds the editor. Both only change how the text looks or where it scrolls.
import type { Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';

const dim = Decoration.line({ class: 'cm-md-dim' });
/** Longest paragraph scanned on each side of the caret. */
const SCAN = 2000;

function dimmed(view: EditorView): DecorationSet {
  const { doc } = view.state;
  const at = doc.lineAt(view.state.selection.main.head).number;
  const blank = (n: number) => !doc.line(n).text.trim();
  let first = at;
  let last = at;
  if (!blank(at)) {
    for (let i = 0; first > 1 && !blank(first - 1) && i < SCAN; i++) first--;
    for (let i = 0; last < doc.lines && !blank(last + 1) && i < SCAN; i++) last++;
  }
  const out = [];
  for (const r of view.visibleRanges.length ? view.visibleRanges : [view.viewport]) {
    for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) if (n < first || n > last) out.push(dim.range(doc.line(n).from));
  }
  return Decoration.set(out);
}

/** Everything but the paragraph being written is dimmed (opacity only, set in the theme). */
export const focusMode = (): Extension =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = dimmed(view);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.selectionSet || u.viewportChanged) this.decorations = dimmed(u.view);
      }
    },
    { decorations: (v) => v.decorations },
  );

/** Keeps the caret line in the middle of the window as the caret moves. */
export const typewriter = (): Extension => [
  EditorView.editorAttributes.of({ class: 'cm-typewriter' }),
  ViewPlugin.fromClass(
    class {
      update(u: ViewUpdate) {
        if (!u.selectionSet && !u.docChanged) return;
        const view = u.view;
        view.requestMeasure({
          read: () => {
            const c = view.coordsAtPos(view.state.selection.main.head);
            if (!c) return null;
            const box = view.scrollDOM.getBoundingClientRect();
            return c.top + (c.bottom - c.top) / 2 - (box.top + box.height / 2);
          },
          write: (delta) => {
            if (delta !== null && Math.abs(delta) > 1) view.scrollDOM.scrollTop += delta;
          },
        });
      }
    },
  ),
];

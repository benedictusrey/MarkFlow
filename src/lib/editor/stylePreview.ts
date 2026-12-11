// A heading style shown on the caret line while the pointer rests on a gallery entry. A decoration only: the
// document and the undo history are never touched.
import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

const setPreview = StateEffect.define<number | null>();

const decos = new Map<number, Decoration>();
const deco = (level: number) => {
  let d = decos.get(level);
  if (!d) decos.set(level, (d = Decoration.line({ class: `cm-md-pv${level}` })));
  return d;
};

const field = StateField.define<{ level: number | null; set: DecorationSet }>({
  create: () => ({ level: null, set: Decoration.none }),
  update(value, tr) {
    let level = value.level;
    for (const e of tr.effects) if (e.is(setPreview)) level = e.value;
    if (level === null) return value.level === null ? value : { level: null, set: Decoration.none };
    if (level === value.level && !tr.docChanged && !tr.selection) return value;
    const line = tr.state.doc.lineAt(tr.state.selection.main.head);
    return { level, set: Decoration.set([deco(level).range(line.from)]) };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.set),
});

export const stylePreview = (): Extension => field;

/** Show heading `level` (0 for plain text) on the caret line, or remove the preview with null. */
export function previewStyle(view: EditorView, level: number | null): void {
  view.dispatch({ effects: setPreview.of(level) });
}

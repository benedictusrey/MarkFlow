// The selection inside code. CodeMirror draws the selection in a layer behind the lines, and the background of a code
// block or of inline code is opaque, so it would hide the selection. Over code the selection is therefore drawn again, as
// a translucent fill on the selected text itself (a mark, above the line's background, below the glyphs). It costs
// nothing while nothing is selected, so typing is not touched.
import { syntaxTree } from '@codemirror/language';
import { type EditorState, type Range } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';

const CODE = new Set(['FencedCode', 'CodeBlock', 'InlineCode']);
const fill = Decoration.mark({ class: 'cm-md-sel' });

function build(view: EditorView): DecorationSet {
  const state: EditorState = view.state;
  const marks: Array<Range<Decoration>> = [];
  const tree = syntaxTree(state);
  for (const r of state.selection.ranges) {
    if (r.empty) continue;
    for (const vis of view.visibleRanges) {
      const from = Math.max(r.from, vis.from);
      const to = Math.min(r.to, vis.to);
      if (from >= to) continue;
      tree.iterate({
        from,
        to,
        enter(node) {
          if (!CODE.has(node.name)) return;
          const a = Math.max(node.from, from);
          const b = Math.min(node.to, to);
          if (b > a) marks.push(fill.range(a, b));
          return false;
        },
      });
    }
  }
  return Decoration.set(marks, true);
}

const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      const selecting = u.state.selection.ranges.some((r) => !r.empty);
      // The parser may finish (or change its mind about) a stretch of text with no change to the text or the selection.
      const reparsed = selecting && syntaxTree(u.startState) !== syntaxTree(u.state);
      if (u.selectionSet || u.docChanged || u.viewportChanged || reparsed) this.decorations = selecting || this.decorations.size ? build(u.view) : this.decorations;
    }
  },
  { decorations: (v) => v.decorations },
);

/** The selection inside code and inline code, drawn as a fill on the text. */
export const codeSelection = [plugin];

export const codeSelectionTheme = EditorView.theme({
  // The same translucent colour as the layer behind; it lies over the code colour, so the text on it is tested on that blend.
  '.cm-md-sel': { backgroundColor: 'var(--selection)' },
});

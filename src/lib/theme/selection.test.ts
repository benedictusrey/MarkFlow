import { drawSelection, EditorView } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_THEMES } from './builtin';
import { parseColor } from './contrast';

// Where does CodeMirror draw the selection? Behind the lines. So the opaque background of a code block (and of inline code)
// hides it there, and codeSelection.ts draws the selection again as a fill on the text over code; `contrastChecks`
// measures text over both blends (over the editor background, and over the code background).

let view: EditorView | undefined;
afterEach(() => view?.destroy());

describe('the selection and code backgrounds', () => {
  it('the selection layer is drawn below the content, in the scroller\'s own stacking context', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    view = new EditorView({ state: EditorState.create({ doc: 'a\n```\ncode\n```', extensions: [drawSelection()] }), parent });
    const layer = view.dom.querySelector<HTMLElement>('.cm-selectionLayer')!;
    expect(layer).toBeTruthy();
    expect(Number(layer.style.zIndex)).toBeLessThan(0);
    expect(layer.parentElement?.classList.contains('cm-scroller')).toBe(true);
    // The lines live in .cm-content, a later sibling in the same scroller: they paint over a layer with a negative z-index.
    expect(layer.parentElement?.querySelector('.cm-content')).toBeTruthy();
    parent.remove();
  });
  it.each(BUILTIN_THEMES.map((t) => [t.id, t.def] as const))('%s: the code backgrounds are opaque, so they hide the layer', (_id, def) => {
    expect(parseColor(def.syntax['--md-code-bg'])?.a).toBe(1);
    expect(parseColor(def.preview['--prose-code-bg'])?.a).toBe(1);
  });
});

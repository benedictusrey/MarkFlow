import { afterEach, describe, expect, it } from 'vitest';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { liveStyle, type LiveStyleOptions } from './liveStyle';

let view: EditorView | undefined;

function make(doc: string, caret = 0, opts: LiveStyleOptions = {}): EditorView {
  const parent = document.createElement('div');
  document.body.append(parent);
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: EditorSelection.single(caret),
      extensions: [markdown({ base: markdownLanguage, addKeymap: false }), liveStyle({ resolveImage: (s) => `asset://${s}`, ...opts })],
    }),
  });
  return view;
}

afterEach(() => {
  view?.destroy();
  view?.dom.parentElement?.remove();
  view = undefined;
});

describe('syntax marks', () => {
  it('hides the ** marks when the caret is outside the bold node', () => {
    const v = make('a **bold** b', 0);
    expect(v.contentDOM.textContent).toBe('a bold b');
    expect(v.contentDOM.querySelector('.cm-md-strong')).toBeTruthy();
  });

  it('reveals the marks when the caret is inside the node, and hides them again outside', () => {
    const v = make('a **bold** b', 5);
    expect(v.contentDOM.textContent).toBe('a **bold** b');
    v.dispatch({ selection: { anchor: 12 } });
    expect(v.contentDOM.textContent).toBe('a bold b');
  });

  it('reveals the marks while a selection touches the node', () => {
    const v = make('a **bold** b', 0);
    v.dispatch({ selection: { anchor: 0, head: 4 } });
    expect(v.contentDOM.textContent).toBe('a **bold** b');
  });

  it('hides backticks and link syntax outside, shows them inside', () => {
    const v = make('x `code` and [text](https://e.com) y', 0);
    expect(v.contentDOM.textContent).toBe('x code and text y');
    v.dispatch({ selection: { anchor: 4 } });
    expect(v.contentDOM.textContent).toContain('`code`');
    expect(v.contentDOM.textContent).not.toContain('https://e.com');
  });

  it('hides the heading mark off the heading line only', () => {
    const v = make('# Title\n\nbody', 12);
    expect(v.contentDOM.textContent).toBe('Titlebody');
    v.dispatch({ selection: { anchor: 3 } });
    expect(v.contentDOM.textContent).toBe('# Titlebody');
  });
});

describe('block styling', () => {
  it('gives heading lines their level class', () => {
    const v = make('# One\n\n## Two\n\n###### Six', 25);
    expect(v.contentDOM.querySelector('.cm-line.cm-md-h1')).toBeTruthy();
    expect(v.contentDOM.querySelector('.cm-line.cm-md-h2')).toBeTruthy();
    expect(v.contentDOM.querySelector('.cm-line.cm-md-h6')).toBeTruthy();
  });

  it('draws a horizontal rule on its own line', () => {
    const v = make('above\n\n---\n\nbelow', 0);
    expect(v.contentDOM.querySelector('.cm-line.cm-md-hr')).toBeTruthy();
  });

  it('sets table rows in the code face and pads cells so the columns line up', () => {
    const v = make('| a | b |\n|---|---|\n| longer | c |\n', 0);
    expect(v.contentDOM.querySelectorAll('.cm-line.cm-md-table-row')).toHaveLength(3);
    expect(v.contentDOM.querySelectorAll('.cm-md-pad').length).toBeGreaterThan(0);
  });
});

describe('task checkboxes', () => {
  it('renders a checkbox and toggles [ ] to [x] when clicked', () => {
    const v = make('- [ ] todo\n- [x] done\n\nend', v_end());
    const boxes = v.contentDOM.querySelectorAll<HTMLInputElement>('input.cm-md-task');
    expect(boxes).toHaveLength(2);
    expect(boxes[0]!.checked).toBe(false);
    expect(boxes[1]!.checked).toBe(true);
    boxes[0]!.click();
    expect(v.state.doc.toString()).toBe('- [x] todo\n- [x] done\n\nend');
    v.contentDOM.querySelectorAll<HTMLInputElement>('input.cm-md-task')[1]!.click();
    expect(v.state.doc.toString()).toBe('- [x] todo\n- [ ] done\n\nend');
  });
});

function v_end(): number {
  return 24;
}

describe('images', () => {
  it('shows a lazy image widget below its line with the resolved src', () => {
    const v = make('Look ![a pic](x.png) here\n\nend', 30);
    const img = v.contentDOM.querySelector<HTMLImageElement>('.cm-md-image img');
    expect(img).toBeTruthy();
    expect(img!.getAttribute('src')).toBe('asset://x.png');
    expect(img!.getAttribute('alt')).toBe('a pic');
    expect(img!.getAttribute('loading')).toBe('lazy');
    expect(img!.getAttribute('decoding')).toBe('async');
  });

  it('shows a muted note when the image cannot load', () => {
    const v = make('![a](x.png)\n', 0);
    v.contentDOM.querySelector('.cm-md-image img')!.dispatchEvent(new Event('error'));
    expect(v.contentDOM.querySelector('.cm-md-image-missing')?.textContent).toBe('Image not found');
  });

  it('ignores images inside code', () => {
    const v = make('```\n![a](x.png)\n```\n', 0);
    expect(v.contentDOM.querySelector('.cm-md-image')).toBeNull();
  });

  it('adds and removes the widget as the line is edited', () => {
    const v = make('hello\n', 0);
    expect(v.contentDOM.querySelector('.cm-md-image')).toBeNull();
    v.dispatch({ changes: { from: 5, insert: ' ![a](y.png)' } });
    expect(v.contentDOM.querySelector('.cm-md-image img')?.getAttribute('src')).toBe('asset://y.png');
    v.dispatch({ changes: { from: 5, to: 17 } });
    expect(v.contentDOM.querySelector('.cm-md-image')).toBeNull();
  });

  it('draws no widget for an image the resolver returns null for (remote images off), and the others stay', () => {
    const v = make('![r](https://example.com/a.png)\n\n![l](b.png)\n', 0, { resolveImage: (s) => (/^https?:/.test(s) ? null : `asset://${s}`) });
    expect([...v.contentDOM.querySelectorAll('.cm-md-image img')].map((i) => i.getAttribute('src'))).toEqual(['asset://b.png']);
  });

  it('large-file mode turns image widgets off', () => {
    const v = make('![a](x.png)\n', 0, { largeFile: true });
    expect(v.contentDOM.querySelector('.cm-md-image')).toBeNull();
  });
});

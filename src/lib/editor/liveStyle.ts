// Live styling for Markdown: classes from the Lezer tree, syntax marks that fold away when the caret is
// elsewhere, clickable task boxes, image previews, drawn rules and aligned tables.
//
// Decorations are rebuilt only for the visible ranges, and only when the document, the viewport, the
// selection or the parse tree changes. Image previews are block widgets, which CodeMirror only accepts
// from a state field, so they live in their own field and are rescanned a changed line at a time.
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { Facet, StateEffect, StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { t } from '../i18n/t';

export interface LiveStyleOptions {
  /** Past the large-file threshold: no image previews and no table padding. */
  largeFile?: boolean;
  /** Maps the URL written in the Markdown to one the webview can load; '' means it cannot be resolved, null that no image is drawn. */
  resolveImage?: (src: string) => string | null;
}

/** On: syntax marks stay visible everywhere, not only around the caret. */
export const alwaysMarks = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) });

/** Tables taller than this are styled but not column-aligned. */
const MAX_ALIGNED_ROWS = 300;

/** The tag that opens a GitHub alert (`> [!NOTE]`): a link reference to the parser, not to the reader. */
const ALERT = /^\[!(?:note|tip|important|warning|caution)\]$/i;

const FOLDING_OWNERS = new Set(['Link', 'InlineCode', 'Emphasis', 'StrongEmphasis', 'Strikethrough']);
const mark = Decoration.mark({ class: 'cm-md-mark' });
const hidden = Decoration.replace({});
const inline = {
  StrongEmphasis: Decoration.mark({ class: 'cm-md-strong' }),
  Emphasis: Decoration.mark({ class: 'cm-md-em' }),
  Strikethrough: Decoration.mark({ class: 'cm-md-strike' }),
  InlineCode: Decoration.mark({ class: 'cm-md-code' }),
  Link: Decoration.mark({ class: 'cm-md-link' }),
} as const;
const lineDecos = new Map<string, Decoration>();
function lineDeco(cls: string): Decoration {
  let d = lineDecos.get(cls);
  if (!d) lineDecos.set(cls, (d = Decoration.line({ class: cls })));
  return d;
}

class TaskWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(other: TaskWidget): boolean {
    return other.checked === this.checked;
  }
  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-md-task';
    box.checked = this.checked;
    box.tabIndex = -1;
    box.setAttribute('aria-label', t(this.checked ? 'editor.taskDone' : 'editor.taskTodo'));
    // Keep the caret and focus where they are; the click does the work.
    box.addEventListener('mousedown', (e) => e.preventDefault());
    box.addEventListener('click', (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(box);
      const marker = view.state.sliceDoc(pos, pos + 3);
      if (!/^\[[ xX]\]$/.test(marker)) return;
      view.dispatch({
        changes: { from: pos + 1, to: pos + 2, insert: marker[1] === ' ' ? 'x' : ' ' },
        userEvent: 'input.task',
      });
    });
    return box;
  }
  ignoreEvent(): boolean {
    return false;
  }
}

class PadWidget extends WidgetType {
  constructor(readonly chars: number) {
    super();
  }
  eq(other: PadWidget): boolean {
    return other.chars === this.chars;
  }
  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-md-pad';
    el.setAttribute('aria-hidden', 'true');
    el.style.width = `${this.chars}ch`;
    return el;
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly generation: number,
  ) {
    super();
  }
  eq(other: ImageWidget): boolean {
    return other.src === this.src && other.alt === this.alt && other.generation === this.generation;
  }
  get estimatedHeight(): number {
    return 160;
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-md-image';
    const missing = () => {
      wrap.replaceChildren();
      const note = document.createElement('div');
      note.className = 'cm-md-image-missing';
      note.textContent = t('editor.imageNotFound');
      wrap.append(note);
      view.requestMeasure();
    };
    if (!this.src) {
      missing();
      return wrap;
    }
    const img = document.createElement('img');
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
    img.setAttribute('alt', this.alt);
    img.addEventListener('load', () => view.requestMeasure());
    img.addEventListener('error', missing);
    img.setAttribute('src', this.src);
    wrap.append(img);
    return wrap;
  }
}

const rescanImages = StateEffect.define<null>();
const IMAGE = /!\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const CODE_NODES = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'CodeText']);

interface Images {
  set: DecorationSet;
  generation: number;
}

function imageField(resolve: (src: string) => string | null): StateField<Images> {
  const scan = (state: EditorState, from: number, to: number, generation: number): Range<Decoration>[] => {
    const out: Range<Decoration>[] = [];
    const tree = syntaxTree(state);
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      if (!line.text.includes('![')) continue;
      IMAGE.lastIndex = 0;
      for (let m = IMAGE.exec(line.text); m; m = IMAGE.exec(line.text)) {
        let inCode = false;
        for (let n: { name: string; parent: unknown } | null = tree.resolveInner(line.from + m.index, 1); n; n = n.parent as typeof n) {
          if (CODE_NODES.has(n.name)) inCode = true;
        }
        if (inCode) continue;
        const resolved = resolve(m[2]!);
        if (resolved === null) continue;
        const widget = new ImageWidget(resolved, m[1]!, generation);
        out.push(Decoration.widget({ widget, block: true, side: 1 }).range(line.to));
      }
    }
    return out;
  };
  const full = (state: EditorState, generation: number): Images => {
    const doc = state.doc;
    if (doc.length < 4 || !doc.toString().includes('![')) return { set: Decoration.none, generation };
    ensureSyntaxTree(state, Math.min(doc.length, 200_000), 25);
    return { set: Decoration.set(scan(state, 0, doc.length, generation), true), generation };
  };
  return StateField.define<Images>({
    create: (state) => full(state, 0),
    update(value, tr) {
      if (tr.effects.some((e) => e.is(rescanImages))) return full(tr.state, value.generation + 1);
      if (!tr.docChanged) return value;
      const spans: Array<[number, number]> = [];
      tr.changes.iterChangedRanges((_a, _b, from, to) => {
        const a = tr.state.doc.lineAt(from).from;
        const b = tr.state.doc.lineAt(to).to;
        const last = spans[spans.length - 1];
        if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
        else spans.push([a, b]);
      });
      const added = spans.flatMap(([a, b]) => scan(tr.state, a, b, value.generation));
      const set = value.set.map(tr.changes).update({
        filter: (from) => !spans.some(([a, b]) => from >= a && from <= b),
        add: added,
        sort: true,
      });
      return { set, generation: value.generation };
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.set),
  });
}

/** Offsets (within the line) between the `|` separators of a table row, as [segment width, end offset] pairs. */
function tableSegments(text: string): Array<[number, number]> {
  const bounds: number[] = [];
  const trimmed = text.trimEnd();
  const lead = text.length - text.trimStart().length;
  for (let i = 0; i < trimmed.length; i++) if (trimmed[i] === '|' && trimmed[i - 1] !== '\\') bounds.push(i);
  if (trimmed[lead] !== '|') bounds.unshift(-1);
  if (trimmed[trimmed.length - 1] !== '|') bounds.push(trimmed.length);
  const out: Array<[number, number]> = [];
  for (let k = 0; k + 1 < bounds.length; k++) out.push([bounds[k + 1]! - bounds[k]! - 1, bounds[k + 1]!]);
  return out;
}

function build(view: EditorView, largeFile: boolean): DecorationSet {
  const { state, visibleRanges, viewport } = view;
  const doc = state.doc;
  const sel = state.selection.ranges;
  const out: Range<Decoration>[] = [];
  const always = state.facet(alwaysMarks);
  const touches = (from: number, to: number) => always || sel.some((r) => r.from <= to && r.to >= from);
  /** A syntax mark: dimmed while its owner is being edited, folded away otherwise. */
  const fold = (from: number, to: number, ownerFrom: number, ownerTo: number) => {
    if (from >= to) return;
    out.push((touches(ownerFrom, ownerTo) ? mark : hidden).range(from, to));
  };
  const tree = syntaxTree(state);
  const ranges = visibleRanges.length ? visibleRanges : [viewport];

  for (const vr of ranges) {
    const lines = (from: number, to: number, cls: string) => {
      const last = doc.lineAt(Math.min(to, vr.to)).number;
      for (let n = doc.lineAt(Math.max(from, vr.from)).number; n <= last; n++) out.push(lineDeco(cls).range(doc.line(n).from));
    };
    tree.iterate({
      from: vr.from,
      to: vr.to,
      enter(node) {
        const name = node.name;
        const heading = /^ATXHeading([1-6])$/.exec(name) ?? /^SetextHeading([12])$/.exec(name);
        if (heading) {
          out.push(lineDeco(`cm-md-h${heading[1]}`).range(doc.lineAt(node.from).from));
          return;
        }
        if (name === 'Link' && node.to - node.from <= 12 && ALERT.test(doc.sliceString(node.from, node.to))) {
          out.push(inline.StrongEmphasis.range(node.from, node.to));
          return false;
        }
        switch (name) {
          case 'FrontMatter':
            lines(node.from, node.to, 'cm-md-frontmatter');
            return;
          case 'StrongEmphasis':
          case 'Emphasis':
          case 'Strikethrough':
          case 'InlineCode':
          case 'Link':
            out.push(inline[name].range(node.from, node.to));
            return;
          case 'HeaderMark': {
            const owner = node.node.parent;
            if (!owner) return;
            if (owner.name.startsWith('ATX')) {
              const lead = node.from === owner.from;
              const end = lead && doc.sliceString(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to;
              fold(node.from, end, owner.from, owner.to);
            } else out.push(mark.range(node.from, node.to));
            return;
          }
          case 'EmphasisMark':
          case 'StrikethroughMark':
          case 'CodeMark':
          case 'LinkMark':
          case 'LinkLabel':
          case 'LinkTitle':
          case 'URL': {
            const owner = node.node.parent;
            if (!owner) return;
            if (owner.name === 'FencedCode' || owner.name === 'Image') out.push(mark.range(node.from, node.to));
            else if (FOLDING_OWNERS.has(owner.name)) fold(node.from, node.to, owner.from, owner.to);
            return;
          }
          case 'CodeInfo':
          case 'QuoteMark':
          case 'ListMark':
          case 'TableDelimiter':
            out.push(mark.range(node.from, node.to));
            return;
          case 'FencedCode':
          case 'CodeBlock':
            lines(node.from, node.to, 'cm-md-codeblock');
            return;
          case 'Blockquote':
            lines(node.from, node.to, 'cm-md-quote');
            return;
          case 'TaskMarker': {
            const checked = /[xX]/.test(doc.sliceString(node.from, node.to));
            if (touches(node.from, node.to)) out.push(mark.range(node.from, node.to));
            else out.push(Decoration.replace({ widget: new TaskWidget(checked) }).range(node.from, node.to));
            return;
          }
          case 'HorizontalRule': {
            const line = doc.lineAt(node.from);
            out.push(lineDeco('cm-md-hr').range(line.from));
            fold(node.from, node.to, line.from, line.to);
            return;
          }
          case 'Table': {
            const first = doc.lineAt(node.from).number;
            const last = doc.lineAt(node.to).number;
            const align = !largeFile && last - first < MAX_ALIGNED_ROWS;
            const widths: number[] = [];
            const rows = new Map<number, Array<[number, number]>>();
            if (align) {
              for (let n = first; n <= last; n++) {
                const segs = tableSegments(doc.line(n).text);
                rows.set(n, segs);
                segs.forEach(([w], k) => (widths[k] = Math.max(widths[k] ?? 0, w)));
              }
            }
            for (let n = Math.max(first, doc.lineAt(vr.from).number); n <= Math.min(last, doc.lineAt(vr.to).number); n++) {
              const line = doc.line(n);
              out.push(lineDeco(n === first ? 'cm-md-table-row cm-md-table-head' : 'cm-md-table-row').range(line.from));
              rows.get(n)?.forEach(([w, end], k) => {
                const pad = widths[k]! - w;
                if (pad > 0) out.push(Decoration.widget({ widget: new PadWidget(pad), side: -1 }).range(line.from + end));
              });
            }
            return;
          }
        }
      },
    });
  }
  return Decoration.set(out, true);
}

export function liveStyle(opts: LiveStyleOptions = {}): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view, !!opts.largeFile);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged || u.selectionSet || syntaxTree(u.startState) !== syntaxTree(u.state) || u.startState.facet(alwaysMarks) !== u.state.facet(alwaysMarks)) this.decorations = build(u.view, !!opts.largeFile);
      }
    },
    { decorations: (v) => v.decorations },
  );
  return opts.largeFile ? plugin : [plugin, imageField(opts.resolveImage ?? ((s) => s))];
}

/** Ask the editor to look at its image lines again (the document moved folder, or the asset scope opened). */
export const refreshImages: StateEffect<null> = rescanImages.of(null);

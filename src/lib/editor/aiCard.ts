// The AI result card's place in the editor (A8): a block widget under the text it works on, with no change to the
// document. The card itself is a Svelte component loaded when the first card opens; the model it shows lives in
// `ai/assist.svelte.ts`. What this file keeps is where the text is, followed through every edit, so Accept can tell
// whether the text it was asked to replace is still there.
import { EditorSelection, Prec, StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, type DecorationSet } from '@codemirror/view';
import { mount, unmount } from 'svelte';

export interface CardAnchor {
  id: number;
  /** The text the card works on, followed through edits. */
  from: number;
  to: number;
  /** The selection when the card opened, for Esc to give back. */
  anchor: number;
  head: number;
}

export const openCardEffect = StateEffect.define<CardAnchor>();
export const closeCardEffect = StateEffect.define<number>();

/** The card's place in this editor state; one card per editor. */
export const cardField = StateField.define<CardAnchor | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(openCardEffect)) return e.value;
      if (e.is(closeCardEffect) && value?.id === e.value) return null;
    }
    if (!value || !tr.docChanged) return value;
    const from = tr.changes.mapPos(value.from, 1);
    const to = Math.max(from, tr.changes.mapPos(value.to, -1));
    return { ...value, from, to, anchor: tr.changes.mapPos(value.anchor, 1), head: tr.changes.mapPos(value.head, 1) };
  },
});

/** What the controller lends the editor: is this card still the one on screen, and how to put it away. */
export const cardHooks: { live: (id: number) => boolean; discard: () => void } = {
  live: () => false,
  discard: () => {},
};

class CardWidget extends WidgetType {
  private app: Record<string, unknown> | null = null;
  private gone = false;
  constructor(readonly id: number) {
    super();
  }
  eq(other: CardWidget): boolean {
    return other.id === this.id;
  }
  toDOM(): HTMLElement {
    const host = document.createElement('div');
    host.className = 'mf-ai-card';
    if (!cardHooks.live(this.id)) {
      host.hidden = true;
      return host;
    }
    // The card's code comes when the first card opens, not with the editor.
    void import('../suggest/AiResultCard.svelte').then((m) => {
      if (!this.gone) this.app = mount(m.default, { target: host, props: { id: this.id } }) as Record<string, unknown>;
    });
    return host;
  }
  updateDOM(): boolean {
    return true;
  }
  destroy(): void {
    this.gone = true;
    if (this.app) void unmount(this.app);
    this.app = null;
  }
  // Clicks and keys inside the card are the card's, not the editor's.
  ignoreEvent(): boolean {
    return true;
  }
}

function build(state: import('@codemirror/state').EditorState): DecorationSet {
  const c = state.field(cardField);
  if (!c) return Decoration.none;
  const at = state.doc.lineAt(Math.min(c.to, state.doc.length)).to;
  const out = [Decoration.widget({ widget: new CardWidget(c.id), block: true, side: 1 }).range(at)];
  if (c.to > c.from) out.unshift(Decoration.mark({ class: 'mf-ai-target' }).range(c.from, c.to));
  return Decoration.set(out, true);
}

const cardDecorations = StateField.define<DecorationSet>({
  create: (state) => build(state),
  update(value, tr) {
    const was = tr.startState.field(cardField);
    const now = tr.state.field(cardField);
    return tr.docChanged || was !== now ? build(tr.state) : value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** A state that comes back with a card nobody shows any more (another tab was open meanwhile) drops it. */
const tidy = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      const c = view.state.field(cardField);
      if (c && !cardHooks.live(c.id)) queueMicrotask(() => view.dispatch({ effects: closeCardEffect.of(c.id) }));
    }
  },
);

/** Esc puts the card away, before any other key of the editor sees it. */
const cardKeys = Prec.highest(
  keymap.of([
    {
      key: 'Escape',
      run: (view) => {
        const c = view.state.field(cardField);
        if (!c || !cardHooks.live(c.id)) return false;
        cardHooks.discard();
        return true;
      },
    },
  ]),
);

export function aiCard(): Extension {
  return [cardField, cardDecorations, tidy, cardKeys];
}

/** Selection to give back when a card is put away. */
export const restoreSelection = (c: CardAnchor, length: number) => EditorSelection.range(Math.min(c.anchor, length), Math.min(c.head, length));

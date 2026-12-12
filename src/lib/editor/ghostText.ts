// AI ghost text (A7, R110): after a 1.2 s pause at the end of a prose paragraph the Quick profile is asked for the
// next sentence or two, and the reply shows in grey after the caret. Tab takes it, Ctrl+Right takes a word, Esc drops
// it. It is a floating surface of the suggestion policy, so one thing shows at a time and nothing shows during IME
// composition. Anything the writer does cancels the request; an error or refusal discards the text without a word.
//
// Nothing runs on the keystroke path beyond cancelling and re-arming one timer. Whether the settings allow it at all
// (Helpful, AI kind on, a profile with a key, an acknowledged origin, never-send off) is asked only when the timer fires.
import { syntaxTree } from '@codemirror/language';
import { Annotation, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { ghostReady, pathFor, profilesFresh } from '../ai/gate';
import { continueTarget, paragraphAt, payloadOf } from '../ai/payload';
import { startRun, type AiRun } from '../ai/run';
import { ignores, suggestionEnabled } from '../suggest/engine.svelte';
import { createPolicy } from '../suggest/policy';
import { hideSurface, showSurface, visibleSurface, type Surface } from '../suggest/surfaces';
import { editorEditable } from './active';
import { frontMatterRange } from './completions/trigger';

/** A pause this long at the end of a paragraph, and ghost text asks. */
export const GHOST_PAUSE_MS = 1200;
/** Fewer words than this and the paragraph is too short to continue. */
const MIN_WORDS = 3;

/** What ghost text needs from the rest of the app; the editor is given the real one, the tests their own. */
export interface GhostEnv {
  /** The Quick profile to ask and the origin it goes to, or null when any condition of the settings is not met. */
  ready(docId: string): { profileId: string; origin: string } | null;
  /** Read the profiles (and the document's sidecar) again before asking. */
  fresh(docId: string): Promise<void>;
  /** The file of the document, for the backend's own never-send check (null: untitled). */
  docPath?(docId: string): string | null;
  /** Called when "Never send" or anything else the gate reads may have changed. */
  subscribe?(cb: () => void): () => void;
  /** The editor on screen can be edited (not locked, not in Preview). */
  editable(): boolean;
  run: typeof startRun;
}

export const defaultGhostEnv = (): GhostEnv => ({
  ready: ghostReady,
  fresh: async (docId) => {
    await profilesFresh();
    await ignores.ensure(docId, pathFor(docId));
  },
  docPath: pathFor,
  subscribe: (cb) => ignores.subscribe(cb),
  editable: editorEditable,
  run: startRun,
});

// ---- Where ghost text may ask ---------------------------------------------------------------------------------

export interface GhostContext {
  /** The caret: the end of the paragraph. */
  pos: number;
  /** Where the paragraph starts. */
  from: number;
  /** The paragraph. */
  text: string;
  /** How many sentence ends it holds. */
  ends: number;
}

const BARE_MARKER = /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s+\[[ xX]\])?\s*$/;
const NOT_PROSE = /^(?:FencedCode|CodeBlock|InlineCode|Table|HTMLBlock|CommentBlock|ProcessingInstructionBlock|ATXHeading|SetextHeading|HorizontalRule|LinkReference)/;
const SENTENCE_END = /[.!?…](?=["'”’)\]]*(?:\s|$))/g;

const sentenceEnds = (text: string): number => text.match(SENTENCE_END)?.length ?? 0;

/** Inline math is open on this line (an odd number of unescaped dollar signs before the caret). */
function inInlineMath(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  const before = state.sliceDoc(line.from, pos).replace(/\\\$/g, '');
  return (before.replace(/\$\$/g, '').match(/\$/g)?.length ?? 0) % 2 === 1;
}

/** Is a display math block (`$$ ... $$`) open at `pos`? Looks back only through this paragraph, never the whole document. */
function inDisplayMath(state: EditorState, from: number, pos: number): boolean {
  const text = state.sliceDoc(from, pos).replace(/\\\$/g, '');
  return (text.match(/\$\$/g)?.length ?? 0) % 2 === 1;
}

/** The paragraph the caret ends, when ghost text may continue it; null in code, front matter, math, tables, headings and so on. */
export function ghostContext(state: EditorState): GhostContext | null {
  if (state.selection.ranges.length !== 1) return null;
  const { head, empty } = state.selection.main;
  if (!empty) return null;
  const doc = state.doc;
  const line = doc.lineAt(head);
  if (head !== line.to || line.text.trim() === '' || BARE_MARKER.test(line.text) || line.text.trimStart().startsWith('|')) return null;
  // The paragraph ends here: the next line is blank, or there is none.
  if (line.number < doc.lines && doc.line(line.number + 1).text.trim() !== '') return null;
  const fm = frontMatterRange(doc);
  if (fm && head <= fm.to) return null;
  if (inInlineMath(state, head)) return null;
  // The tree as it stands: the parser has had its idle time while the writer paused. A tree that has not reached
  // the caret yet is not forced here (that work would land on a keystroke); the next pause asks again.
  const tree = syntaxTree(state);
  if (tree.length < head) return null;
  for (let node: { name: string; parent: unknown } | null = tree.resolveInner(head, -1); node; node = node.parent as typeof node) {
    if (NOT_PROSE.test(node.name)) return null;
  }
  const p = paragraphAt(doc, head);
  if (!p) return null;
  if (inDisplayMath(state, p.from, head)) return null;
  const text = doc.sliceString(p.from, head);
  if (text.trim().split(/\s+/).length < MIN_WORDS) return null;
  return { pos: head, from: p.from, text, ends: sentenceEnds(text) };
}

// ---- The widget -------------------------------------------------------------------------------------------------

interface Ghost {
  pos: number;
  text: string;
}
const setGhost = StateEffect.define<Ghost | null>();
/** Marks the transaction that takes ghost text in: the ghost is its own doing, not an edit that cancels it. */
const ghostAccepted = Annotation.define<boolean>();

class GhostWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(other: GhostWidget): boolean {
    return other.text === this.text;
  }
  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'mf-ghost';
    el.setAttribute('aria-hidden', 'true');
    el.textContent = this.text;
    return el;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

/** What is showing; any edit or move of the caret clears it by itself. */
const ghostField = StateField.define<Ghost | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setGhost)) return e.value;
    return value && (tr.docChanged || tr.selection) ? null : value;
  },
  provide: (f) => EditorView.decorations.from(f, (g): DecorationSet => (g ? Decoration.set([Decoration.widget({ widget: new GhostWidget(g.text), side: 1 }).range(g.pos)]) : Decoration.none)),
});

/** The reply as ghost text: its first paragraph, with a space after the text before it when one is needed. */
function shape(before: string, raw: string): string {
  const first = raw.replace(/^\s+/, '').split(/\n\s*\n/)[0]!.trimEnd();
  if (first === '') return '';
  const last = before.slice(-1);
  const space = last !== '' && !/\s/.test(last) && !/^[.,;:!?)\]”’]/.test(first) ? ' ' : '';
  return space + first;
}

// ---- The plugin -------------------------------------------------------------------------------------------------

interface Opts {
  docId: string;
  largeFile?: boolean;
  env?: GhostEnv;
}

class GhostPlugin {
  private readonly env: GhostEnv;
  private readonly policy = createPolicy({ enabled: (kind) => suggestionEnabled(kind) });
  private timer: ReturnType<typeof setTimeout> | undefined;
  private run: AiRun | null = null;
  private token = 0;
  private composing = false;
  private destroyed = false;
  /** Text of the reply so far, as ghost text (what is, or will be, shown). */
  private shown = '';
  private visible = false;
  /** The paragraph that was asked about, and how many sentence ends it had: it is not asked again until it has more. */
  private asked: { from: number; ends: number } | null = null;
  private readonly surface: Surface;
  private readonly unsubscribe: (() => void) | undefined;

  constructor(
    readonly view: EditorView,
    private readonly opts: Opts,
  ) {
    this.env = opts.env ?? defaultGhostEnv();
    instances.set(view, this);
    this.surface = { kind: 'ghost', accept: () => this.accept(), acceptWord: () => this.acceptWord(), dismiss: () => this.dismiss() };
    // "Never send" turned on (the ribbon, the dialog), or the gate shut for any other reason: whatever is pending, asking
    // or showing goes, not only what is visible.
    this.unsubscribe = this.env.subscribe?.(() => {
      if (!this.destroyed && !this.env.ready(this.opts.docId)) this.hide();
    });
  }

  update(u: ViewUpdate): void {
    if (u.transactions.some((tr) => tr.annotation(ghostAccepted))) return;
    if (!u.docChanged && !u.selectionSet && !u.focusChanged) return;
    if (u.docChanged && this.asked) this.asked.from = u.changes.mapPos(this.asked.from, -1);
    // The editor clears the ghost by itself on any change; here the request and the timer go too.
    this.stop();
    if (u.docChanged && !this.opts.largeFile && u.transactions.some((tr) => (tr.isUserEvent('input') && !tr.isUserEvent('input.ai')) || tr.isUserEvent('delete'))) {
      this.policy.noteKeystroke();
      // Not even a timer in Quiet or Off: the settings are read here, once, as a plain lookup.
      if (suggestionEnabled('ai')) this.timer = setTimeout(() => void this.fire(), GHOST_PAUSE_MS);
    }
  }

  /** The request, the timer and the surface go; no dispatch (this runs inside updates). */
  private stop(): void {
    this.token++;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.run?.cancel();
    this.run = null;
    this.shown = '';
    if (this.visible) {
      this.visible = false;
      hideSurface(this.surface);
    }
  }

  /** As `stop`, and the widget comes off the page now. */
  private hide(): void {
    const was = this.visible;
    this.stop();
    if (was && !this.destroyed) this.dispatch(setGhost.of(null));
  }

  private dispatch(effect: StateEffect<Ghost | null>, extra: { changes?: { from: number; insert: string }; selection?: { anchor: number } } = {}): void {
    try {
      this.view.dispatch({ effects: effect, ...extra, ...(extra.changes ? { userEvent: 'input.ai', annotations: ghostAccepted.of(true) } : {}) });
    } catch {
      // Asked in the middle of an update (a popover took the surface): the page catches up a moment later.
      queueMicrotask(() => {
        if (!this.destroyed) this.view.dispatch({ effects: effect });
      });
    }
  }

  private async fire(): Promise<void> {
    this.timer = undefined;
    const view = this.view;
    if (this.destroyed || this.composing || view.composing || !view.hasFocus || !this.env.editable()) return;
    const state = view.state;
    const ctx = ghostContext(state);
    if (!ctx) return;
    if (this.asked && this.asked.from === ctx.from && ctx.ends <= this.asked.ends) return;
    this.policy.noteComposition(false);
    this.policy.setSurface(visibleSurface()?.kind ?? null);
    if (!this.policy.canShow('ghost')) return;
    const token = this.token;
    await this.env.fresh(this.opts.docId);
    // Anything typed or moved (or the gate shut) while the profiles were read: not now.
    if (this.destroyed || token !== this.token || this.composing || !this.env.editable() || view.state.doc !== state.doc || !view.state.selection.eq(state.selection)) return;
    const ready = this.env.ready(this.opts.docId);
    if (!ready) return;
    this.asked = { from: ctx.from, ends: ctx.ends };
    this.request(ready, state, ctx);
  }

  private request(ready: { profileId: string; origin: string }, state: EditorState, ctx: GhostContext): void {
    const target = continueTarget(state, ctx.pos);
    const token = ++this.token;
    const mine = () => token === this.token && !this.destroyed;
    const show = (raw: string, final: boolean) => {
      const text = shape(target.before, raw);
      // The first whole word has to be there before anything shows.
      if (!this.visible && !(final ? text.trim() !== '' : /\S\s/.test(raw.replace(/^\s+/, '')))) return;
      if (text === '') return;
      this.shown = text;
      this.dispatch(setGhost.of({ pos: ctx.pos, text }));
      if (!this.visible) {
        this.visible = true;
        showSurface(this.surface);
      }
    };
    this.run = this.env.run(ready.profileId, 'ghost', payloadOf({ text: target.text, before: target.before, headingPath: target.headingPath }), {
      onText: (full) => {
        if (mine()) show(full, false);
      },
      onDone: (full) => {
        if (!mine()) return;
        this.run = null;
        show(full, true);
      },
      // An error, a refusal, a stall: nothing shows and nothing is said.
      onError: () => {
        if (mine()) this.hide();
      },
    }, { docPath: this.env.docPath?.(this.opts.docId) ?? null, origin: ready.origin });
  }

  // -- Tab, Ctrl+Right, Esc --

  /** Put `text` into the document at the caret, as one step of its own. */
  private take(text: string, rest: string): boolean {
    const g = this.view.state.field(ghostField);
    if (!g || !this.visible || !this.env.editable()) return false;
    const to = g.pos + text.length;
    this.run?.cancel();
    this.run = null;
    this.token++;
    this.dispatch(setGhost.of(rest === '' ? null : { pos: to, text: rest }), { changes: { from: g.pos, insert: text }, selection: { anchor: to } });
    this.shown = rest;
    if (rest === '') {
      this.visible = false;
      hideSurface(this.surface);
    }
    // What was taken is not typed: it does not make the paragraph ask again.
    const p = ghostContext(this.view.state);
    if (p) this.asked = { from: p.from, ends: p.ends };
    else if (this.asked) this.asked.ends = Math.max(this.asked.ends, sentenceEnds(this.view.state.sliceDoc(this.asked.from, to)));
    return true;
  }

  accept(): boolean {
    return this.take(this.shown, '');
  }

  acceptWord(): boolean {
    const word = /^\s*\S+/.exec(this.shown)?.[0];
    if (!word) return false;
    return this.take(word, this.shown.slice(word.length));
  }

  dismiss(): void {
    this.hide();
  }

  readonly handlers = {
    compositionstart: () => {
      this.composing = true;
      this.policy.noteComposition(true);
      this.hide();
    },
    compositionend: () => {
      this.composing = false;
      this.policy.noteComposition(false);
    },
    blur: () => this.hide(),
  };

  destroy(): void {
    this.destroyed = true;
    this.unsubscribe?.();
    if (instances.get(this.view) === this) instances.delete(this.view);
    this.stop();
  }
}

const pluginOf = (opts: Opts) =>
  ViewPlugin.define((view) => new GhostPlugin(view, opts), {
    eventHandlers: {
      compositionstart(this: GhostPlugin) {
        this.handlers.compositionstart();
      },
      compositionend(this: GhostPlugin) {
        this.handlers.compositionend();
      },
      blur(this: GhostPlugin) {
        this.handlers.blur();
      },
    },
  });

const instances = new WeakMap<EditorView, GhostPlugin>();

/** Take all of the ghost text showing in `view` (what Tab does). */
export function acceptGhost(view: EditorView): boolean {
  return instances.get(view)?.accept() ?? false;
}

export function ghostText(opts: Opts): Extension {
  return [ghostField, pluginOf(opts)];
}

// The editor's side of the suggestion pipeline (A7): sources report diagnostics after the typing pause, the policy
// decides when each may appear, and this extension draws them (underlines by kind, a gutter mark, a lightbulb when
// the caret is on one) and applies their fixes. Nothing here runs on the keystroke path except a timer reset, a
// note to the policy and CodeMirror's own mapping of the marks through the change.
import { ChangeSet, Compartment, EditorState, RangeSet, RangeSetBuilder, RangeValue, StateEffect, StateField, type ChangeSpec, type Extension, type Text } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, ViewPlugin, gutter, type DecorationSet, type PluginValue, type ViewUpdate } from '@codemirror/view';
import { activeEditor } from './active';
import { t } from '../i18n/t';
import { docPath, diagnosticAllowed, ignores, onSuggestionSettings, published, suggestionConfigKey, suggestionEnabled } from '../suggest/engine.svelte';
import { createPolicy, QUIET_MS, wordAt, type Policy } from '../suggest/policy';
import { diagnosticSources, subscribeSources } from '../suggest/sources';
import { subscribeSurface, visibleSurface } from '../suggest/surfaces';
import type { DiagKind, Diagnostic, Fix, TextChange, TextRange } from '../suggest/types';
import { openQuickFixAt } from '../suggest/quickfix.svelte';

/** A diagnostic that is held or on the page: what the source said, plus where it came from and a stable id. */
export interface Shown extends Diagnostic {
  id: number;
  source: string;
}

/**
 * One step of the document's history, linked forward. A diagnostic remembers the step it was added at, so the
 * changes made since can be found without keeping every step for ever (steps nobody points at are collected).
 */
class Link {
  next: Link | null = null;
  constructor(readonly changes: ChangeSet) {}
}

/** What the decoration of a diagnostic carries: the diagnostic and its fixes, moved through the history up to `upTo`. */
interface Entry {
  shown: Shown;
  memo: { upTo: Link; fixes: Fix[] };
}

/** After this many changes the fixes of every diagnostic are brought up to date, so old history can be let go. */
const COMPACT_EVERY = 64;

/**
 * A fix moved through a change, each of its edits on its own (a fix may edit in several places; a uniform shift
 * would put the later ones in the wrong place). Null when the change touched text a fix edits: such a fix is stale.
 */
export function mapFix(fix: Fix, changes: ChangeSet): Fix | null {
  const moved: TextChange[] = [];
  for (const c of fix.changes) {
    let hit = false;
    changes.iterChangedRanges((fa, ta) => {
      if (c.from === c.to ? fa < c.from && c.from < ta : fa < c.to && c.from < ta) hit = true;
    });
    if (hit) return null;
    const from = changes.mapPos(c.from, 1);
    moved.push({ ...c, from, to: c.from === c.to ? from : changes.mapPos(c.to, -1) });
  }
  return { ...fix, changes: moved };
}

const mapFixes = (fixes: Fix[], changes: ChangeSet): Fix[] => fixes.flatMap((f) => mapFix(f, changes) ?? []);

/** A diagnostic as it stands now (positions follow the text), for the menu and the Review pane. */
export interface DiagItem {
  id: number;
  from: number;
  to: number;
  kind: DiagKind;
  rule: string;
  message: string;
  fixes: Fix[];
  /** 1-based line of `from`. */
  line: number;
}

// ---- State ------------------------------------------------------------------------------------------------

class OnceMark extends RangeValue {
  constructor(readonly rule: string) {
    super();
  }
  eq(other: RangeValue): boolean {
    return other instanceof OnceMark && other.rule === this.rule;
  }
}

interface DiagState {
  set: DecorationSet;
  /** Diagnostics ignored this once: session only, and gone as soon as the text under them is edited. */
  once: RangeSet<OnceMark>;
  /** Start of the line that shows the lightbulb. */
  bulb: number | null;
  /** The newest step of the document's history. */
  tail: Link;
  /** Changes since the fixes were last brought up to date. */
  since: number;
}

const addDiagnostics = StateEffect.define<Shown[]>();
const removeDiagnostics = StateEffect.define<(d: Shown) => boolean>();
const ignoreOnceMark = StateEffect.define<{ from: number; to: number; rule: string }>();
const setBulb = StateEffect.define<number | null>();

const entryOf = (deco: Decoration): Entry => (deco.spec as { entry: Entry }).entry;
const valueOf = (deco: Decoration): Shown => entryOf(deco).shown;
let nextId = 1;

const markFor = (d: Shown, at: Link): Decoration => {
  const entry: Entry = { shown: d, memo: { upTo: at, fixes: d.fixes } };
  return Decoration.mark({ class: `mf-diag mf-diag-${d.kind}`, attributes: { title: d.message }, entry });
};

/** Marks that the change touched are dropped (the text under them is not what was judged any more). */
function dropTouched<V extends RangeValue | Decoration>(set: RangeSet<V>, changes: ChangeSet): RangeSet<V> {
  if (set.size === 0) return set;
  const doomed = new Set<V>();
  changes.iterChangedRanges((_fa, _ta, fb, tb) => {
    set.between(fb, tb, (_f, _t, v) => {
      doomed.add(v);
    });
  });
  return doomed.size ? set.update({ filter: (_f, _t, v) => !doomed.has(v) }) : set;
}

const diagField = StateField.define<DiagState>({
  create: () => ({ set: Decoration.none, once: RangeSet.empty, bulb: null, tail: new Link(ChangeSet.empty(0)), since: 0 }),
  update(value, tr) {
    let { set, once, bulb, tail, since } = value;
    if (tr.docChanged) {
      const link = new Link(tr.changes);
      tail.next = link;
      tail = link;
      since++;
      if (set.size) set = dropTouched(set.map(tr.changes), tr.changes);
      if (once.size) once = dropTouched(once.map(tr.changes), tr.changes);
      if (bulb !== null) bulb = tr.changes.mapPos(bulb, -1);
      if (since >= COMPACT_EVERY) {
        // Each diagnostic holds the history from where its fixes were last moved to; moving them now lets the rest go.
        for (const it = set.iter(); it.value; it.next()) fixesNow(entryOf(it.value), tail);
        since = 0;
      }
    }
    for (const e of tr.effects) {
      if (e.is(addDiagnostics)) {
        const add = e.value.filter((d) => d.to > d.from && d.to <= tr.state.doc.length).map((d) => markFor(d, tail).range(d.from, d.to));
        if (add.length) set = set.update({ add, sort: true });
      } else if (e.is(removeDiagnostics)) {
        const doomed = e.value;
        if (set.size) set = set.update({ filter: (from, to, deco) => !doomed({ ...valueOf(deco), from, to }) });
      } else if (e.is(ignoreOnceMark)) {
        const { from, to, rule } = e.value;
        once = once.update({ add: [new OnceMark(rule).range(from, to)], sort: true });
      } else if (e.is(setBulb)) bulb = e.value;
    }
    if (set === value.set && once === value.once && bulb === value.bulb && tail === value.tail) return value;
    return { set, once, bulb, tail, since };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.set),
});

// ---- Reading the state ------------------------------------------------------------------------------------

/** Move `fixes` from step `from` up to `tail`; null when `tail` cannot be reached from there (an unrelated state). */
function carry(fixes: Fix[], from: Link, tail: Link): Fix[] | null {
  let out = fixes;
  for (let l: Link | null = from; l !== tail; ) {
    l = l.next;
    if (!l) return null;
    out = mapFixes(out, l.changes);
  }
  return out;
}

/** The fixes of a diagnostic in the text as it is now: each edit moved through the changes made since it was found. */
function fixesNow(entry: Entry, tail: Link): Fix[] {
  const memo = entry.memo;
  if (memo.upTo === tail) return memo.fixes;
  const fixes = carry(memo.fixes, memo.upTo, tail);
  // Reading a state older than what was already moved to: nothing safe to offer.
  if (!fixes) return [];
  memo.upTo = tail;
  memo.fixes = fixes;
  return fixes;
}

function itemOf(state: EditorState, from: number, to: number, entry: Entry): DiagItem {
  const d = entry.shown;
  const tail = state.field(diagField).tail;
  return { id: d.id, from, to, kind: d.kind, rule: d.rule, message: d.message, fixes: fixesNow(entry, tail), line: state.doc.lineAt(from).number };
}

/** How many history steps the diagnostics of a state still hold on to (for tests: it stays bounded however long the session). */
export function retainedHistory(state: EditorState): number {
  const cur = state.field(diagField, false);
  if (!cur) return 0;
  let deepest = 0;
  for (const it = cur.set.iter(); it.value; it.next()) {
    let n = 0;
    for (let l: Link | null = entryOf(it.value).memo.upTo; l && l !== cur.tail; l = l.next) n++;
    deepest = Math.max(deepest, n);
  }
  return deepest;
}

/** Every diagnostic on the page, in document order, with its current position. */
export function diagnosticList(state: EditorState): DiagItem[] {
  const out: DiagItem[] = [];
  const cur = state.field(diagField, false);
  if (!cur) return out;
  for (const it = cur.set.iter(); it.value; it.next()) out.push(itemOf(state, it.from, it.to, entryOf(it.value)));
  return out;
}

export function findDiagnostic(state: EditorState, id: number): DiagItem | null {
  return diagnosticList(state).find((d) => d.id === id) ?? null;
}

/** The diagnostic the caret is on or touches; the narrowest when several overlap. */
export function diagnosticAt(state: EditorState, pos: number): DiagItem | null {
  const cur = state.field(diagField, false);
  if (!cur || cur.set.size === 0) return null;
  let best: DiagItem | null = null;
  cur.set.between(pos, pos, (from, to, deco) => {
    if (!best || to - from < best.to - best.from) best = itemOf(state, from, to, entryOf(deco));
  });
  return best;
}

export function hasDiagnostics(state: EditorState): boolean {
  return (state.field(diagField, false)?.set.size ?? 0) > 0;
}

// ---- Acting on diagnostics --------------------------------------------------------------------------------

/** Apply one fix of a diagnostic: one transaction, so one undo step. */
export function applyFix(view: EditorView, id: number, fixIndex = 0): boolean {
  if (view.state.readOnly) return false;
  const d = findDiagnostic(view.state, id);
  const fix = d?.fixes[fixIndex];
  if (!d || !fix) return false;
  view.dispatch({ changes: fix.changes, userEvent: 'markflow.fix', scrollIntoView: false });
  return true;
}

/**
 * The first safe (lossless) fix of every diagnostic of `kind`, in one transaction: one undo step. Fixes that are
 * not safe (a rewrite of the author's words) are left to be chosen one by one. Returns how many were applied.
 */
export function applyAll(view: EditorView, kind: DiagKind): number {
  if (view.state.readOnly) return 0;
  const changes: ChangeSpec[] = [];
  let applied = 0;
  let end = -1;
  for (const d of diagnosticList(view.state)) {
    const fix = d.kind === kind ? d.fixes.find((f) => f.safe) : undefined;
    if (!fix || fix.changes.length === 0) continue;
    const from = Math.min(...fix.changes.map((c) => c.from));
    const to = Math.max(...fix.changes.map((c) => c.to));
    // Two fixes that touch the same text cannot both go in; the later one stays for the next round.
    if (from < end) continue;
    end = to;
    changes.push(...fix.changes);
    applied++;
  }
  if (applied) view.dispatch({ changes, userEvent: 'markflow.fix', scrollIntoView: false });
  return applied;
}

/** How many diagnostics of `kind` have a safe fix, the ones fix-all would apply. */
export const fixableCount = (state: EditorState, kind: DiagKind): number => diagnosticList(state).filter((d) => d.kind === kind && d.fixes.some((f) => f.safe)).length;

/** Ignore this one occurrence for the session. */
export function ignoreOnce(view: EditorView, id: number): boolean {
  const d = findDiagnostic(view.state, id);
  if (!d) return false;
  view.dispatch({ effects: [ignoreOnceMark.of({ from: d.from, to: d.to, rule: d.rule }), removeDiagnostics.of((v) => v.id === id)] });
  return true;
}

/** Move the caret to a diagnostic and bring it into view; the menu does not open by itself. */
export function revealDiagnostic(view: EditorView, d: Pick<DiagItem, 'from'>): void {
  view.dispatch({ selection: { anchor: d.from }, effects: EditorView.scrollIntoView(d.from, { y: 'center' }), userEvent: 'select' });
}

/** F8 and Shift+F8: the next or previous diagnostic from the caret, wrapping round. */
export function walkDiagnostics(view: EditorView, dir: 1 | -1): DiagItem | null {
  const list = diagnosticList(view.state);
  if (list.length === 0) return null;
  const head = view.state.selection.main.head;
  const target = dir === 1 ? (list.find((d) => d.from > head) ?? list[0]!) : ([...list].reverse().find((d) => d.from < head) ?? list.at(-1)!);
  revealDiagnostic(view, target);
  return target;
}

// ---- Gutter -----------------------------------------------------------------------------------------------

const BULB_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>';

class BarMarker extends GutterMarker {
  constructor(readonly kind: DiagKind) {
    super();
  }
  eq(other: GutterMarker): boolean {
    return other instanceof BarMarker && other.kind === this.kind;
  }
  toDOM(): Node {
    const el = document.createElement('span');
    el.className = `mf-gutter-bar mf-gutter-${this.kind}`;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', t('suggest.gutter'));
    return el;
  }
}

class BulbMarker extends GutterMarker {
  eq(other: GutterMarker): boolean {
    return other instanceof BulbMarker;
  }
  toDOM(): Node {
    const el = document.createElement('span');
    el.className = 'mf-gutter-bulb';
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', t('suggest.lightbulb', { keys: 'Ctrl+.' }));
    el.title = t('suggest.lightbulb', { keys: 'Ctrl+.' });
    el.innerHTML = BULB_SVG;
    return el;
  }
}

const KIND_RANK: Record<DiagKind, number> = { spelling: 0, style: 1, hygiene: 2 };

function gutterMarkers(state: EditorState): RangeSet<GutterMarker> {
  const cur = state.field(diagField, false);
  if (!cur || (cur.set.size === 0 && cur.bulb === null)) return RangeSet.empty;
  const byLine = new Map<number, DiagKind>();
  for (const it = cur.set.iter(); it.value; it.next()) {
    const at = state.doc.lineAt(it.from).from;
    const kind = valueOf(it.value).kind;
    const known = byLine.get(at);
    if (known === undefined || KIND_RANK[kind] < KIND_RANK[known]) byLine.set(at, kind);
  }
  const marks = new Map<number, GutterMarker>([...byLine].map(([at, kind]) => [at, new BarMarker(kind)]));
  if (cur.bulb !== null && cur.bulb <= state.doc.length) marks.set(state.doc.lineAt(cur.bulb).from, new BulbMarker());
  const b = new RangeSetBuilder<GutterMarker>();
  for (const at of [...marks.keys()].sort((a, c) => a - c)) b.add(at, at, marks.get(at)!);
  return b.finish();
}

const suggestGutter = gutter({
  class: 'mf-diag-gutter',
  markers: (view) => gutterMarkers(view.state),
  lineMarkerChange: (u) => {
    const a = u.startState.field(diagField, false);
    const b = u.state.field(diagField, false);
    return a !== b;
  },
  domEventHandlers: {
    mousedown(view, line, event) {
      const cur = view.state.field(diagField, false);
      if (!cur || cur.bulb === null || view.state.doc.lineAt(cur.bulb).from !== line.from) return false;
      const target = (event.target as HTMLElement).closest('.mf-gutter-bulb');
      if (!target) return false;
      event.preventDefault();
      const d = diagnosticAt(view.state, view.state.selection.main.head);
      // A click on the lightbulb is a request like Ctrl+., and is held to the same rules (not mid-composition).
      if (d && canOpenQuickFix(view)) openQuickFixAt(view, d.id, target as HTMLElement);
      return true;
    },
  },
});

// ---- The scanner ------------------------------------------------------------------------------------------

/** Past this size only what is on screen is looked at; the rest is looked at as it is scrolled to. */
const WHOLE_DOC_MAX = 500_000;
const BLOCK_LINES = 400;
const POLL_MS = 500;
/** A compositionstart with no change after it for this long is not a composition the editor knows of. */
const COMPOSITION_HINT_MS = 1000;
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph']);

/** Widen to whole blocks (runs of non-blank lines), so a source judges a paragraph rather than a fragment. */
function blocks(doc: Text, ranges: TextRange[]): TextRange[] {
  const out: TextRange[] = [];
  for (const r of ranges) {
    let first = doc.lineAt(Math.max(0, Math.min(r.from, doc.length))).number;
    let last = doc.lineAt(Math.max(0, Math.min(r.to, doc.length))).number;
    for (let n = 0; first > 1 && n < BLOCK_LINES && doc.line(first - 1).text.trim() !== ''; n++) first--;
    for (let n = 0; last < doc.lines && n < BLOCK_LINES && doc.line(last + 1).text.trim() !== ''; n++) last++;
    out.push({ from: doc.line(first).from, to: doc.line(last).to });
  }
  out.sort((a, b) => a.from - b.from);
  const merged: TextRange[] = [];
  for (const r of out) {
    const prev = merged.at(-1);
    if (prev && r.from <= prev.to + 1) prev.to = Math.max(prev.to, r.to);
    else merged.push({ ...r });
  }
  return merged;
}

const touches = (a: TextRange, ranges: TextRange[]) => ranges.some((r) => a.from <= r.to && r.from <= a.to);

/** What a view's scanner knew about its document when the view let go of it (a tab switch), so coming back is cheap. */
interface Snapshot {
  doc: Text;
  /** The marks on the page when it was kept: the snapshot only fits a state that still has these very marks. */
  marks: DiagState;
  /** The sources, settings and ignores it was judged under. */
  config: string;
  /** Diagnostics found but not yet shown (positions are in `doc`). */
  held: Shown[];
}

const SNAPSHOTS_MAX = 8;
const snapshots = new Map<string, Snapshot>();
const scanners = new WeakMap<EditorView, Scanner>();

/** Forget what was kept about documents (tests, and a document that was closed). */
export function forgetSnapshots(docId?: string): void {
  if (docId === undefined) snapshots.clear();
  else snapshots.delete(docId);
}

/**
 * May a request for the quick-fix menu (Ctrl+. or a click on the lightbulb) be served now? The menu only opens
 * when asked for, and even then never during IME composition or a drag (A7 rules 2 and 5).
 */
export function canOpenQuickFix(view: EditorView): boolean {
  const scanner = scanners.get(view);
  return scanner ? scanner.canOpenQuickFix() : !view.composing;
}

/**
 * May a completion popover open now? The policy decides (A7 rules 1 and 2): the Completions kind is on, no
 * composition or drag, no other floating surface, and typing has paused unless the user asked (Ctrl+Space).
 */
export function completionAllowed(view: EditorView, explicit: boolean): boolean {
  const scanner = scanners.get(view);
  return scanner ? scanner.canOpenCompletion(explicit) : !view.composing;
}

interface ScanOptions {
  docId: string;
  /** Holds the gutter, which is only in the editor while there is something to mark. */
  gutterSlot: Compartment;
}

class Scanner implements PluginValue {
  readonly policy: Policy<Shown> = createPolicy<Shown>({ enabled: (kind) => suggestionEnabled(kind) });
  private readonly docId: string;
  private readonly gutterSlot: Compartment;
  private gutterOn = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private poll: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  private busy = false;
  private again = false;
  /** The window lost focus in the middle of a composition: the browser will not finish it, so it is over. */
  private compositionLost = false;
  /** When a compositionstart was last seen. The editor counts a composition only from its first change, so this covers the gap. */
  private compositionHintAt: number | null = null;
  private dragging = false;
  /** Marks to remove that waited for a composition to end. */
  private readonly staleWaiting = new Set<number>();
  /** Text positions the next scan must look at, valid before `sinceDirty`. */
  private dirty: TextRange[] = [];
  private sinceDirty: ChangeSet | null = null;
  /** Changes since the held diagnostics had their positions set. */
  private sinceQueue: ChangeSet | null = null;
  /** Changes made while a scan was running (its answers are in the old text). */
  private sinceScan: ChangeSet | null = null;
  private scanning = false;
  /** Where the user last edited: the hygiene marks of that line wait until the caret leaves it. */
  private editAt: number | null = null;
  private readonly offs: Array<() => void> = [];
  private readonly onUp = () => {
    if (!this.dragging) return;
    this.dragging = false;
    this.policy.noteDrag(false);
    this.schedule();
  };

  constructor(readonly view: EditorView, opts: ScanOptions) {
    this.docId = opts.docId;
    this.gutterSlot = opts.gutterSlot;
    this.offs.push(
      onSuggestionSettings(() => this.refilter()),
      subscribeSources((ids) => {
        if (!ids || ids.has(this.docId)) this.rescanAll();
      }),
      ignores.subscribe(() => this.refilter()),
      subscribeSurface(() => this.surfaceChanged()),
    );
    if (typeof MutationObserver !== 'undefined') {
      this.shown = new MutationObserver(() => this.resume());
      this.shown.observe(view.dom.ownerDocument.documentElement, { attributes: true, subtree: true, attributeFilter: ['inert', 'hidden'] });
    }
    view.dom.ownerDocument.addEventListener('mouseup', this.onUp, true);
    view.dom.ownerDocument.addEventListener('dragend', this.onUp, true);
    scanners.set(view, this);
    this.gutterOn = this.gutterSlot.get(view.state) === suggestGutter;
    const snap = snapshots.get(this.docId);
    snapshots.delete(this.docId);
    const config = suggestionConfigKey(this.docId, diagnosticSources().map((x) => x.id));
    void ignores.load(this.docId, docPath(this.docId));
    if (snap && snap.marks === view.state.field(diagField, false) && snap.doc.eq(view.state.doc) && snap.config === config) {
      // Back on a document that has not changed: what was found stands, no pass over the whole text.
      this.policy.queue(snap.held);
      queueMicrotask(() => {
        if (this.destroyed) return;
        this.syncGutter();
        this.schedule();
        published(view);
      });
    } else {
      this.rescanAll();
      queueMicrotask(() => published(view));
    }
  }

  /** The editor's own word on whether a composition is going on; the events only prompt a look. */
  private syncComposition(): boolean {
    if (this.compositionLost && !this.view.composing) this.compositionLost = false;
    const hinted = this.compositionHintAt !== null && Date.now() - this.compositionHintAt < COMPOSITION_HINT_MS;
    const now = !this.compositionLost && (this.view.composing || hinted);
    this.policy.noteComposition(now);
    return now;
  }

  canOpenQuickFix(): boolean {
    if (this.syncComposition()) return false;
    this.policy.setSurface(visibleSurface()?.kind ?? null);
    return this.policy.canShow('quickfix', { explicit: true });
  }

  canOpenCompletion(explicit: boolean): boolean {
    if (this.syncComposition()) return false;
    this.policy.setSurface(visibleSurface()?.kind ?? null);
    return this.policy.canShow('completion', { explicit });
  }

  /** A floating surface came or went. A popover takes the lightbulb off the page; whatever it held back is let out when it is gone. */
  private surfaceChanged(): void {
    if (this.destroyed) return;
    if (visibleSurface()?.kind === 'completion') {
      // Not inside the update that announced it.
      queueMicrotask(() => {
        const cur = this.destroyed ? null : this.view.state.field(diagField, false);
        if (cur && cur.bulb !== null && visibleSurface()?.kind === 'completion') this.view.dispatch({ effects: setBulb.of(null) });
      });
    }
    this.schedule();
  }

  update(u: ViewUpdate): void {
    if (u.docChanged) {
      this.sinceDirty = this.sinceDirty ? this.sinceDirty.compose(u.changes) : u.changes;
      if (this.policy.pending() > 0) this.sinceQueue = this.sinceQueue ? this.sinceQueue.compose(u.changes) : u.changes;
      if (this.scanning) this.sinceScan = this.sinceScan ? this.sinceScan.compose(u.changes) : u.changes;
      if (u.transactions.some((tr) => tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('undo') || tr.isUserEvent('redo'))) {
        this.policy.noteKeystroke();
        this.editAt = u.state.selection.main.head;
      } else if (this.editAt !== null) this.editAt = u.changes.mapPos(this.editAt, -1);
    } else if (u.viewportChanged || this.deferred) {
      // Whatever scrolls into view is looked at: the checks that run in Rust cover only the blocks on screen, and
      // what was checked before is answered from memory there, so a scroll over known blocks costs no request.
      // (A view that was hidden gets its turn when it is shown and measured again.)
      if (this.hidden()) {
        this.deferred = true;
        return;
      }
      if (this.deferred) {
        this.resume();
        return;
      }
      this.dirty.push({ from: u.view.viewport.from, to: u.view.viewport.to });
    } else if (!u.selectionSet && !u.transactions.some((tr) => tr.effects.some((e) => e.is(removeDiagnostics) || e.is(ignoreOnceMark)))) return;
    this.schedule();
  }

  // -- Input the policy needs to know about (each handler is a flag and a timer reset) --

  readonly handlers = {
    keydown: (e: KeyboardEvent) => {
      if (MODIFIER_KEYS.has(e.key)) return;
      this.policy.noteKeystroke();
      // A key while the mouse is thought to be down means the release was missed (it happened outside the window).
      if (this.dragging) {
        this.dragging = false;
        this.policy.noteDrag(false);
      }
    },
    // The events are hints that make the policy hold off at once; `view.composing` is what settles it.
    compositionstart: () => {
      this.compositionLost = false;
      this.compositionHintAt = Date.now();
      this.policy.noteComposition(true);
      this.policy.noteKeystroke();
    },
    compositionend: () => {
      this.compositionHintAt = null;
      this.policy.noteComposition(false);
      this.policy.noteKeystroke();
      this.schedule();
    },
    blur: () => {
      // A composition cut off by losing focus may never send its end.
      if (this.view.composing) this.compositionLost = true;
      this.compositionHintAt = null;
      this.policy.noteComposition(false);
      this.schedule();
    },
    mousedown: (e: MouseEvent) => {
      if (e.button !== 0) return;
      this.dragging = true;
      this.policy.noteDrag(true);
    },
  };

  /** Is the editor out of sight (Preview mode, a pane being switched) or not in the page yet? Nothing is scanned then. */
  private hidden(): boolean {
    const dom = this.view.dom;
    return !dom.isConnected || dom.closest('[inert], [hidden]') !== null;
  }

  /** Looks for the view being shown again: a pane that loses its `inert` or `hidden` mark. */
  private shown?: MutationObserver;

  /** The view is back in sight after a scan was put off: look at everything again (settings may have changed). */
  private resume(): void {
    if (this.destroyed || !this.deferred || this.hidden()) return;
    this.deferred = false;
    this.rescanAll();
  }

  /** A scan was due while the view was hidden; the next update that finds it shown looks at what is on screen. */
  private deferred = false;

  private schedule(): void {
    if (this.hidden()) {
      this.deferred = true;
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), QUIET_MS);
  }

  /** Look at everything again (the first time, or after a setting or a source changed). */
  private rescanAll(): void {
    const len = this.view.state.doc.length;
    this.dirty = len > WHOLE_DOC_MAX ? [{ from: this.view.viewport.from, to: this.view.viewport.to }] : [{ from: 0, to: len }];
    this.sinceDirty = null;
    this.schedule();
  }

  private allowed = (d: Shown): boolean => {
    if (!diagnosticAllowed(this.docId, d)) return false;
    const once = this.view.state.field(diagField, false)?.once;
    if (!once || once.size === 0) return true;
    let hit = false;
    once.between(d.from, d.to, (f, to, v) => {
      if (f === d.from && to === d.to && v.rule === d.rule) hit = true;
    });
    return !hit;
  };

  /** Settings or ignores changed: what is on the page and held is checked again; a kind switched on is looked for. */
  private refilter(): void {
    if (this.destroyed) return;
    this.syncQueue();
    this.policy.remap((d) => (this.allowed(d) ? d : null));
    if (hasDiagnostics(this.view.state)) this.view.dispatch({ effects: removeDiagnostics.of((d) => !this.allowed(d)) });
    this.syncGutter();
    // Turning something back on needs the text looked at again.
    this.rescanAll();
    published(this.view);
  }

  private takeDirty(): TextRange[] {
    const state = this.view.state;
    const mapped = this.dirty.map((r) => (this.sinceDirty ? { from: this.sinceDirty.mapPos(r.from, 1), to: this.sinceDirty.mapPos(r.to, -1) } : { ...r }));
    this.sinceDirty?.iterChangedRanges((_fa, _ta, fb, tb) => {
      mapped.push({ from: fb, to: tb });
    });
    this.dirty = [];
    this.sinceDirty = null;
    const len = state.doc.length;
    const clamped = mapped.map((r) => ({ from: Math.max(0, Math.min(r.from, len)), to: Math.max(0, Math.min(Math.max(r.from, r.to), len)) }));
    if (clamped.length === 1 && clamped[0]!.from === 0 && clamped[0]!.to === len) return clamped;
    return blocks(state.doc, clamped);
  }

  private syncQueue(): void {
    const changes = this.sinceQueue;
    this.sinceQueue = null;
    if (!changes || this.policy.pending() === 0) return;
    const touched: TextRange[] = [];
    changes.iterChangedRanges((fa, ta) => {
      touched.push({ from: fa, to: ta });
    });
    this.policy.remap((d) => {
      if (touches(d, touched)) return null;
      const from = changes.mapPos(d.from, 1);
      const to = changes.mapPos(d.to, -1);
      return to > from ? { ...d, from, to, fixes: mapFixes(d.fixes, changes) } : null;
    });
  }

  private async tick(): Promise<void> {
    if (this.destroyed) return;
    if (this.hidden()) {
      this.deferred = true;
      return;
    }
    // A drag ends with its own event, which schedules again. A composition is looked at again soon, so one whose
    // end never came cannot hold suggestions back for good.
    if (this.syncComposition()) {
      this.schedule();
      return;
    }
    if (this.dragging) return;
    const quiet = this.policy.sinceKeystroke();
    if (quiet < QUIET_MS) {
      this.timer = setTimeout(() => void this.tick(), QUIET_MS - quiet + 1);
      return;
    }
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    try {
      await this.scan();
    } finally {
      this.busy = false;
    }
    if (this.destroyed) return;
    this.flush();
    this.updateBulb();
    this.syncGutter();
    published(this.view);
    if (this.again) {
      this.again = false;
      this.schedule();
    }
  }

  private async scan(): Promise<void> {
    const ranges = this.takeDirty();
    if (ranges.length === 0) return;
    // A source whose kind is switched off is not asked at all (no cost for something that cannot show).
    const sources = diagnosticSources().filter((s) => suggestionEnabled(s.kind));
    if (sources.length === 0) return;
    const doc = this.view.state.doc;
    const ctx = { state: this.view.state, docId: this.docId, visible: { from: this.view.viewport.from, to: this.view.viewport.to } };
    this.scanning = true;
    this.sinceScan = null;
    const done = await Promise.all(
      sources.map(async (s) => {
        try {
          return { source: s.id, diags: await s.run(doc, ranges, ctx) };
        } catch {
          return null;
        }
      }),
    );
    this.scanning = false;
    if (this.destroyed) return;
    const moved = this.sinceScan as ChangeSet | null;
    this.sinceScan = null;
    const state = this.view.state;
    const changedMeanwhile: TextRange[] = [];
    moved?.iterChangedRanges((fa, ta) => {
      changedMeanwhile.push({ from: fa, to: ta });
    });
    const where = moved ? ranges.map((r) => ({ from: moved.mapPos(r.from, 1), to: moved.mapPos(r.to, -1) })) : ranges;
    const ok = done.filter((x): x is { source: string; diags: Diagnostic[] } => x !== null);
    const ran = new Set(ok.map((x) => x.source));
    const found: Shown[] = [];
    for (const { source, diags } of ok) {
      for (const d of diags) {
        // A source may only speak about the blocks it was given; anything else it says is left out.
        if (d.to <= d.from || d.to > doc.length || !touches(d, ranges) || touches(d, changedMeanwhile)) continue;
        const from = moved ? moved.mapPos(d.from, 1) : d.from;
        const to = moved ? moved.mapPos(d.to, -1) : d.to;
        found.push({ ...d, from, to, fixes: moved ? mapFixes(d.fixes, moved) : d.fixes, source, id: nextId++ });
      }
    }
    // What the sources that ran said about these blocks replaces what was held and what is shown there.
    this.syncQueue();
    this.policy.remap((d) => (ran.has(d.source) && touches(d, where) ? null : d));
    const same = (a: { from: number; to: number; rule: string }, b: { from: number; to: number; rule: string }) => a.from === b.from && a.to === b.to && a.rule === b.rule;
    const shown: Array<{ id: number; from: number; to: number; rule: string; source: string }> = [];
    const cur = state.field(diagField, false);
    if (cur) for (const it = cur.set.iter(); it.value; it.next()) if (touches({ from: it.from, to: it.to }, where)) shown.push({ ...valueOf(it.value), from: it.from, to: it.to });
    const fresh: Shown[] = [];
    const keep = new Set<number>();
    for (const d of found) {
      const there = shown.find((s) => same(s, d) && s.source === d.source);
      if (there) keep.add(there.id);
      else if (this.allowed(d)) fresh.push(d);
    }
    const stale = new Set(shown.filter((s) => !keep.has(s.id) && ran.has(s.source)).map((s) => s.id));
    // The marks come off the page after a composition, not in the middle of one.
    if (this.syncComposition()) stale.forEach((id) => this.staleWaiting.add(id));
    else if (stale.size) this.view.dispatch({ effects: removeDiagnostics.of((d) => stale.has(d.id)) });
    this.policy.queue(fresh);
  }

  /** Let the policy say what may appear now; what it holds back is asked again shortly. */
  private flush(): void {
    clearTimeout(this.poll);
    if (this.destroyed) return;
    this.syncQueue();
    const composing = this.syncComposition();
    if (this.staleWaiting.size && !composing) {
      const stale = new Set(this.staleWaiting);
      this.staleWaiting.clear();
      this.view.dispatch({ effects: removeDiagnostics.of((d) => stale.has(d.id)) });
    }
    if (this.policy.pending() === 0) return;
    const state = this.view.state;
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    const word = wordAt(line.text, head - line.from);
    const editing = this.editAt !== null && this.editAt <= state.doc.length && state.doc.lineAt(this.editAt).number === line.number;
    if (!editing) this.editAt = null;
    this.policy.setSurface(visibleSurface()?.kind ?? null);
    const ctx = {
      caretWord: word ? { from: line.from + word.from, to: line.from + word.to } : null,
      caretLine: editing ? { from: line.from, to: line.to } : null,
    };
    const out = this.policy.release(ctx);
    if (out.length) {
      this.view.dispatch({ effects: addDiagnostics.of(out) });
      this.syncGutter();
      published(this.view);
    }
    // Only what is waiting for the rate limit needs the clock. What waits for the caret to leave a word or a line,
    // or for a composition or a drag to end, is looked at again when that happens (each schedules a pass).
    if (this.policy.releasable(ctx) > 0) this.poll = setTimeout(() => this.flush(), POLL_MS);
  }

  /** Remember what is known about the document, if it is all settled: nothing waiting to be looked at or removed. */
  private keep(): void {
    const settled = this.dirty.length === 0 && !this.sinceDirty && !this.busy && !this.scanning && this.staleWaiting.size === 0;
    if (!settled) return;
    this.syncQueue();
    const held: Shown[] = [];
    this.policy.remap((d) => {
      held.push(d);
      return d;
    });
    snapshots.delete(this.docId);
    snapshots.set(this.docId, { doc: this.view.state.doc, marks: this.view.state.field(diagField), config: suggestionConfigKey(this.docId, diagnosticSources().map((x) => x.id)), held });
    for (const old of snapshots.keys()) {
      if (snapshots.size <= SNAPSHOTS_MAX) break;
      snapshots.delete(old);
    }
  }

  /** The gutter is part of the editor only while there is a mark or a lightbulb to show (no empty column of rows otherwise). */
  private syncGutter(): void {
    const cur = this.view.state.field(diagField, false);
    const wanted = !!cur && (cur.set.size > 0 || cur.bulb !== null);
    if (wanted === this.gutterOn) return;
    this.gutterOn = wanted;
    this.view.dispatch({ effects: this.gutterSlot.reconfigure(wanted ? suggestGutter : []) });
  }

  /** The lightbulb follows the caret: on when it is on a flagged range, off when it is not. Frozen while composing. */
  private updateBulb(): void {
    const state = this.view.state;
    const cur = state.field(diagField, false);
    if (!cur) return;
    const composing = this.syncComposition();
    const d = diagnosticAt(state, state.selection.main.head);
    const want = d && this.policy.canShow('lightbulb', { diagKind: d.kind }) ? state.doc.lineAt(d.from).from : null;
    if (d && want === null) return;
    if (!d && (composing || this.dragging)) return;
    if (want !== cur.bulb) this.view.dispatch({ effects: setBulb.of(want) });
  }

  destroy(): void {
    this.destroyed = true;
    this.shown?.disconnect();
    clearTimeout(this.timer);
    clearTimeout(this.poll);
    this.keep();
    this.offs.forEach((off) => off());
    this.view.dom.ownerDocument.removeEventListener('mouseup', this.onUp, true);
    this.view.dom.ownerDocument.removeEventListener('dragend', this.onUp, true);
    queueMicrotask(() => {
      if (activeEditor()?.view === this.view) published(this.view);
    });
  }
}

export interface DiagnosticsOptions {
  /** The document the state belongs to (its ignores are looked up by it). */
  docId: string;
  /** Large-file mode: no suggestions. */
  largeFile?: boolean;
}

export function diagnostics(opts: DiagnosticsOptions): Extension {
  if (opts.largeFile) return [];
  const gutterSlot = new Compartment();
  return [
    diagField,
    gutterSlot.of([]),
    ViewPlugin.define((view) => new Scanner(view, { docId: opts.docId, gutterSlot }), {
      eventHandlers: {
        keydown(this: Scanner, e: KeyboardEvent) {
          this.handlers.keydown(e);
        },
        compositionstart(this: Scanner) {
          this.handlers.compositionstart();
        },
        compositionend(this: Scanner) {
          this.handlers.compositionend();
        },
        blur(this: Scanner) {
          this.handlers.blur();
        },
        mousedown(this: Scanner, e: MouseEvent) {
          this.handlers.mousedown(e);
        },
      },
    }),
  ];
}

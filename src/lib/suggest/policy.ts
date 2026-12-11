// The suggestion policy (A7, rules 1 to 9). Pure: no DOM, no CodeMirror, and an injectable clock, so the rules
// are unit tested as rules. The editor extension (editor/diagnostics.ts) asks it before anything appears.
import type { DiagKind, Diagnostic, SuggestionKind, TextRange } from './types';

/** Rule 2: nothing appears within this long of the last keystroke. */
export const QUIET_MS = 400;
/** Rule 7: at most this many new underlines ... */
export const RATE_MAX = 3;
/** ... per this long of active typing. */
export const RATE_WINDOW_MS = 10_000;
/** Typing counts as stopped (a pause) after this long without a key; the queue is released in full then. */
export const PAUSE_MS = 1500;

export type Intensity = 'off' | 'quiet' | 'helpful';
export type KindSwitches = Record<SuggestionKind, boolean>;
/** What can show: underlines and the lightbulb are marks on the page; the rest are floating surfaces. */
export type SurfaceKind = 'completion' | 'ghost' | 'quickfix' | 'underline' | 'lightbulb';
export type FloatingKind = 'completion' | 'ghost' | 'quickfix';

/** Rule 8: Off shows nothing; Quiet has completions, spelling and Markdown hygiene; Helpful adds style and AI. A kind turned off stays off. */
export function kindEnabled(intensity: Intensity, kinds: KindSwitches, kind: SuggestionKind): boolean {
  if (intensity === 'off' || !kinds[kind]) return false;
  return intensity === 'helpful' || (kind !== 'style' && kind !== 'ai');
}

const WORD = /[\p{L}\p{N}\p{M}_'’-]/u;

/** The word in `text` that the position `pos` is in or touches, as offsets into `text`; null between words. */
export function wordAt(text: string, pos: number): TextRange | null {
  let from = pos;
  let to = pos;
  while (from > 0 && WORD.test(text[from - 1]!)) from--;
  while (to < text.length && WORD.test(text[to]!)) to++;
  // A hyphen or apostrophe on its own is not a word.
  return to > from && /[\p{L}\p{N}]/u.test(text.slice(from, to)) ? { from, to } : null;
}

export interface ShowContext {
  /**
   * The user asked for it (Ctrl+., Ctrl+Space, a click on the lightbulb): it may appear inside the 400 ms quiet window
   * (controller ruling R88). Never during composition or a drag, and the quick-fix menu needs it to open at all.
   */
  explicit?: boolean;
  /** The kind of diagnostic an underline or lightbulb is for. */
  diagKind?: DiagKind;
  /** Where an underline would go, and the word and line the caret is in (rule 3). */
  range?: TextRange;
  caretWord?: TextRange | null;
  caretLine?: TextRange | null;
}

export interface ReleaseContext {
  caretWord?: TextRange | null;
  caretLine?: TextRange | null;
}

export interface PolicyOptions {
  now?: () => number;
  /** Whether a kind may show at all (intensity and the per-kind switches). Default: yes. */
  enabled?: (kind: SuggestionKind) => boolean;
  quietMs?: number;
  pauseMs?: number;
}

export interface Policy<T extends Diagnostic = Diagnostic> {
  /** May `kind` appear now? */
  canShow(kind: SurfaceKind, ctx?: ShowContext): boolean;
  /** A key went down. The only thing the keystroke path calls. */
  noteKeystroke(): void;
  noteComposition(active: boolean): void;
  noteDrag(active: boolean): void;
  /** The floating surface that is up, if any. */
  setSurface(kind: FloatingKind | null): void;
  surface(): FloatingKind | null;
  /** Tab accepts only when a ghost or a popover is visible (rule 4). */
  acceptsTab(): boolean;
  /** Hold new diagnostics until they may appear. */
  queue(diags: T[]): void;
  /** The held diagnostics that may appear now: at most 3 per 10 s while typing goes on, all of them after a pause. */
  release(ctx?: ReleaseContext): T[];
  pending(): number;
  /** How many of the held ones would show now but for the rate limit (those need the clock; the rest wait for something to happen). */
  releasable(ctx?: ReleaseContext): number;
  /** Change or drop what is held (positions moved, or a source ran again). Return null to drop. */
  remap(fn: (d: T) => T | null): void;
  clear(): void;
  /** Milliseconds since the last key, or Infinity before the first. */
  sinceKeystroke(): number;
}

const overlaps = (a: TextRange, b: TextRange) => a.from <= b.to && b.from <= a.to;
const keyOf = (d: Diagnostic) => `${d.from}:${d.to}:${d.rule}`;

export function createPolicy<T extends Diagnostic = Diagnostic>(opts: PolicyOptions = {}): Policy<T> {
  const now = opts.now ?? Date.now;
  const quietMs = opts.quietMs ?? QUIET_MS;
  const pauseMs = opts.pauseMs ?? PAUSE_MS;
  const enabled = opts.enabled ?? (() => true);
  let lastKey = Number.NEGATIVE_INFINITY;
  let composing = false;
  let dragging = false;
  let surface: FloatingKind | null = null;
  let held = new Map<string, T>();
  /** When each underline released during active typing appeared. */
  let window: number[] = [];

  const since = () => now() - lastKey;
  const kindOf = (kind: SurfaceKind, ctx: ShowContext): SuggestionKind | null =>
    kind === 'completion' ? 'completions' : kind === 'ghost' ? 'ai' : kind === 'underline' || kind === 'lightbulb' ? (ctx.diagKind ?? null) : null;

  function canShow(kind: SurfaceKind, ctx: ShowContext = {}): boolean {
    // Rule 2: never during composition or a drag, not even when asked for.
    if (composing || dragging) return false;
    const switched = kindOf(kind, ctx);
    if (switched && !enabled(switched)) return false;
    // Rule 5: the menu only opens when the user asks.
    if (kind === 'quickfix' && !ctx.explicit) return false;
    if (!ctx.explicit && since() < quietMs) return false;
    // Rule 1: one floating surface at a time; a completion popover suppresses everything else.
    if (surface === 'completion' && kind !== 'completion') return false;
    if (surface === 'quickfix' && (kind === 'ghost' || kind === 'completion')) return false;
    if (surface === 'ghost' && kind === 'quickfix') return false;
    if (kind === 'underline') {
      // Rule 3: not on the word being typed; hygiene not on the line being edited.
      const r = ctx.range;
      if (r && ctx.caretWord && ctx.diagKind !== 'hygiene' && overlaps(r, ctx.caretWord)) return false;
      if (r && ctx.caretLine && ctx.diagKind === 'hygiene' && overlaps(r, ctx.caretLine)) return false;
    }
    return true;
  }

  return {
    canShow,
    noteKeystroke() {
      lastKey = now();
    },
    noteComposition(active) {
      composing = active;
    },
    noteDrag(active) {
      dragging = active;
    },
    setSurface(kind) {
      surface = kind;
    },
    surface: () => surface,
    acceptsTab: () => surface === 'completion' || surface === 'ghost',
    queue(diags) {
      for (const d of diags) held.set(keyOf(d), d);
    },
    release(ctx = {}) {
      // Diagnostics of a kind that was switched off meanwhile are dropped, not kept.
      for (const [k, d] of held) if (!enabled(d.kind)) held.delete(k);
      if (held.size === 0 || !canShow('underline')) return [];
      const paused = since() >= pauseMs;
      const t = now();
      if (paused) window = [];
      else window = window.filter((at) => t - at < RATE_WINDOW_MS);
      let budget = paused ? Number.POSITIVE_INFINITY : RATE_MAX - window.length;
      const out: T[] = [];
      // In document order, so the same text always lights up in the same order.
      for (const d of [...held.values()].sort((a, b) => a.from - b.from)) {
        if (budget <= 0) break;
        if (!canShow('underline', { diagKind: d.kind, range: d, caretWord: ctx.caretWord, caretLine: ctx.caretLine })) continue;
        out.push(d);
        held.delete(keyOf(d));
        budget--;
        if (!paused) window.push(t);
      }
      return out;
    },
    pending: () => held.size,
    releasable(ctx = {}) {
      let n = 0;
      for (const d of held.values()) if (enabled(d.kind) && canShow('underline', { diagKind: d.kind, range: d, caretWord: ctx.caretWord, caretLine: ctx.caretLine })) n++;
      return n;
    },
    remap(fn) {
      const next = new Map<string, T>();
      for (const d of held.values()) {
        const m = fn(d);
        if (m) next.set(keyOf(m), m);
      }
      held = next;
    },
    clear() {
      held.clear();
    },
    sinceKeystroke: () => since(),
  };
}

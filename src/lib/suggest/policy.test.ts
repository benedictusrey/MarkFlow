import { describe, expect, it } from 'vitest';
import { createPolicy, kindEnabled, PAUSE_MS, QUIET_MS, wordAt, type Policy } from './policy';
import type { Diagnostic, DiagKind } from './types';

const diag = (from: number, kind: DiagKind = 'spelling', rule = 'spelling.misspelled'): Diagnostic => ({ from, to: from + 3, kind, rule, message: 'm', fixes: [] });

function setup(enabled?: (k: string) => boolean) {
  let now = 100_000;
  const policy: Policy = createPolicy({ now: () => now, enabled: enabled as never });
  return { policy, at: () => now, advance: (ms: number) => (now += ms) };
}

describe('rule 2: when nothing may appear', () => {
  it('shows nothing during IME composition, and again once it ends', () => {
    const { policy, advance } = setup();
    advance(5000);
    expect(policy.canShow('underline')).toBe(true);
    policy.noteComposition(true);
    for (const kind of ['underline', 'completion', 'ghost', 'lightbulb'] as const) expect(policy.canShow(kind, { explicit: true })).toBe(false);
    policy.queue([diag(1)]);
    expect(policy.release()).toEqual([]);
    policy.noteComposition(false);
    expect(policy.release()).toHaveLength(1);
  });

  it('shows nothing during a selection drag', () => {
    const { policy, advance } = setup();
    advance(5000);
    policy.noteDrag(true);
    expect(policy.canShow('underline')).toBe(false);
    expect(policy.canShow('quickfix', { explicit: true })).toBe(false);
    policy.noteDrag(false);
    expect(policy.canShow('underline')).toBe(true);
  });

  it('shows nothing within 400 ms of the last keystroke', () => {
    const { policy, advance } = setup();
    policy.noteKeystroke();
    for (const wait of [0, 100, QUIET_MS - 1]) {
      expect(policy.canShow('underline')).toBe(false);
      expect(policy.canShow('ghost')).toBe(false);
      policy.queue([diag(1)]);
      expect(policy.release()).toEqual([]);
      advance(wait === 0 ? 100 : wait === 100 ? QUIET_MS - 101 : 1);
    }
    expect(policy.canShow('underline')).toBe(true);
    expect(policy.release()).toHaveLength(1);
  });

  it('lets something the user asked for appear inside the quiet window, but not during composition', () => {
    const { policy } = setup();
    policy.noteKeystroke();
    expect(policy.canShow('quickfix')).toBe(false);
    expect(policy.canShow('quickfix', { explicit: true })).toBe(true);
    expect(policy.canShow('completion')).toBe(false);
    expect(policy.canShow('completion', { explicit: true })).toBe(true);
    policy.noteComposition(true);
    expect(policy.canShow('quickfix', { explicit: true })).toBe(false);
  });
});

describe('rule 7: at most 3 new underlines per 10 s of active typing', () => {
  it('lets 3 through while typing goes on, holds the rest, and releases them on a pause', () => {
    const { policy, advance } = setup();
    policy.queue(Array.from({ length: 10 }, (_, i) => diag(i * 10)));
    const released: Diagnostic[] = [];
    // A key every 500 ms for 9.5 s; each time the 400 ms quiet window has passed the policy is asked.
    for (let i = 0; i < 19; i++) {
      policy.noteKeystroke();
      advance(QUIET_MS + 1);
      released.push(...policy.release());
      advance(500 - QUIET_MS - 1);
    }
    expect(released).toHaveLength(3);
    expect(policy.pending()).toBe(7);
    advance(PAUSE_MS);
    expect(policy.release()).toHaveLength(7);
    expect(policy.pending()).toBe(0);
  });

  it('gives 3 more when 10 s of typing have passed', () => {
    const { policy, advance } = setup();
    policy.queue(Array.from({ length: 9 }, (_, i) => diag(i * 10)));
    let count = 0;
    const step = () => {
      policy.noteKeystroke();
      advance(QUIET_MS + 1);
      count += policy.release().length;
      advance(500);
    };
    for (let i = 0; i < 22; i++) step();
    expect(count).toBe(3 + 3);
    expect(policy.pending()).toBe(3);
  });

  it('does not limit a document that is simply opened (no typing)', () => {
    const { policy } = setup();
    policy.queue(Array.from({ length: 50 }, (_, i) => diag(i * 10)));
    expect(policy.release()).toHaveLength(50);
  });

  it('keeps a diagnostic once, whatever the number of times it is queued', () => {
    const { policy } = setup();
    policy.queue([diag(5)]);
    policy.queue([diag(5)]);
    expect(policy.pending()).toBe(1);
  });
});

describe('rule 3: the word being typed', () => {
  it('holds an underline on the word that has the caret and releases it once the caret leaves', () => {
    const { policy, advance } = setup();
    advance(5000);
    const d = diag(10);
    policy.queue([d]);
    expect(policy.release({ caretWord: { from: 11, to: 14 } })).toEqual([]);
    expect(policy.pending()).toBe(1);
    expect(policy.canShow('underline', { diagKind: 'spelling', range: { from: 10, to: 13 }, caretWord: { from: 8, to: 12 } })).toBe(false);
    expect(policy.release({ caretWord: { from: 20, to: 24 } })).toEqual([d]);
  });

  it('counts a caret touching the word as being in it', () => {
    const { policy, advance } = setup();
    advance(5000);
    policy.queue([diag(10)]);
    expect(policy.release({ caretWord: { from: 13, to: 17 } })).toEqual([]);
  });

  it('holds a hygiene mark on the line being edited, but not a spelling mark on that line outside the word', () => {
    const { policy, advance } = setup();
    advance(5000);
    policy.queue([diag(2, 'hygiene', 'hygiene.trailing-spaces'), diag(30, 'spelling')]);
    const out = policy.release({ caretLine: { from: 0, to: 20 } });
    expect(out.map((d) => d.kind)).toEqual(['spelling']);
    expect(policy.release({ caretLine: null }).map((d) => d.kind)).toEqual(['hygiene']);
  });

  it('finds the word around a position', () => {
    expect(wordAt('hello wörld, it’s', 2)).toEqual({ from: 0, to: 5 });
    expect(wordAt('hello wörld, it’s', 5)).toEqual({ from: 0, to: 5 });
    expect(wordAt('hello wörld, it’s', 6)).toEqual({ from: 6, to: 11 });
    expect(wordAt('hello wörld, it’s', 14)).toEqual({ from: 13, to: 17 });
    expect(wordAt('a  b', 2)).toBeNull();
    expect(wordAt('', 0)).toBeNull();
  });
});

describe('rule 1: one floating surface at a time', () => {
  it('lets a completion popover suppress everything else', () => {
    const { policy, advance } = setup();
    advance(5000);
    policy.setSurface('completion');
    expect(policy.canShow('ghost')).toBe(false);
    expect(policy.canShow('quickfix', { explicit: true })).toBe(false);
    expect(policy.canShow('underline')).toBe(false);
    expect(policy.canShow('lightbulb')).toBe(false);
    expect(policy.canShow('completion')).toBe(true);
    policy.queue([diag(1)]);
    expect(policy.release()).toEqual([]);
    policy.setSurface(null);
    expect(policy.release()).toHaveLength(1);
  });

  it('keeps a ghost and a quick-fix menu from showing together; a completion may replace a ghost', () => {
    const { policy, advance } = setup();
    advance(5000);
    policy.setSurface('ghost');
    expect(policy.canShow('quickfix', { explicit: true })).toBe(false);
    expect(policy.canShow('ghost')).toBe(true);
    expect(policy.canShow('completion')).toBe(true);
    policy.setSurface('quickfix');
    expect(policy.canShow('ghost')).toBe(false);
    expect(policy.canShow('completion', { explicit: true })).toBe(false);
  });
});

describe('rule 4: Tab and Esc', () => {
  it('accepts with Tab only when a ghost or a completion popover is up', () => {
    const { policy } = setup();
    expect(policy.acceptsTab()).toBe(false);
    policy.setSurface('quickfix');
    expect(policy.acceptsTab()).toBe(false);
    policy.setSurface('ghost');
    expect(policy.acceptsTab()).toBe(true);
    policy.setSurface('completion');
    expect(policy.acceptsTab()).toBe(true);
    policy.setSurface(null);
    expect(policy.acceptsTab()).toBe(false);
  });
});

describe('rule 5: quick fixes never open by themselves', () => {
  it('refuses the menu unless the user asked', () => {
    const { policy, advance } = setup();
    advance(5000);
    expect(policy.canShow('quickfix')).toBe(false);
    expect(policy.canShow('quickfix', { explicit: true })).toBe(true);
  });
});

describe('rule 8: intensity', () => {
  const kinds = { spelling: true, style: true, hygiene: true, completions: true, ai: true };
  it('maps the levels to the kinds', () => {
    for (const k of Object.keys(kinds) as Array<keyof typeof kinds>) expect(kindEnabled('off', kinds, k)).toBe(false);
    expect(['completions', 'spelling', 'hygiene'].every((k) => kindEnabled('quiet', kinds, k as never))).toBe(true);
    expect(kindEnabled('quiet', kinds, 'style')).toBe(false);
    expect(kindEnabled('quiet', kinds, 'ai')).toBe(false);
    for (const k of Object.keys(kinds) as Array<keyof typeof kinds>) expect(kindEnabled('helpful', kinds, k)).toBe(true);
  });
  it('lets a kind that was turned off stay off at every level', () => {
    expect(kindEnabled('helpful', { ...kinds, style: false }, 'style')).toBe(false);
    expect(kindEnabled('quiet', { ...kinds, spelling: false }, 'spelling')).toBe(false);
  });
  it('shows nothing of a disabled kind', () => {
    const { policy, advance } = setup((k) => k !== 'style');
    advance(5000);
    expect(policy.canShow('underline', { diagKind: 'style' })).toBe(false);
    expect(policy.canShow('underline', { diagKind: 'spelling' })).toBe(true);
    expect(policy.canShow('ghost')).toBe(true);
    policy.queue([diag(1, 'style', 'style.filler'), diag(9, 'spelling')]);
    expect(policy.release().map((d) => d.kind)).toEqual(['spelling']);
    expect(policy.pending()).toBe(0);
  });
});

describe('what still needs the clock', () => {
  it('counts only the held ones that wait for the rate limit, not those that wait for the caret or a composition', () => {
    const { policy, advance } = setup();
    advance(PAUSE_MS - 1);
    policy.noteKeystroke();
    advance(QUIET_MS + 1);
    policy.queue([diag(1), diag(10), diag(20), diag(30), diag(40)]);
    expect(policy.releasable()).toBe(5);
    expect(policy.release()).toHaveLength(3);
    expect(policy.pending()).toBe(2);
    expect(policy.releasable()).toBe(2);
    // The caret sits on the next one: it waits for the caret, the other for the clock.
    expect(policy.releasable({ caretWord: { from: 30, to: 33 } })).toBe(1);
    expect(policy.releasable({ caretWord: { from: 0, to: 100 } })).toBe(0);
    policy.noteComposition(true);
    expect(policy.releasable()).toBe(0);
    policy.noteComposition(false);
    expect(policy.releasable()).toBe(2);
  });
});

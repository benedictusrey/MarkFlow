import { undo } from '@codemirror/commands';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { ignores } from '../suggest/engine.svelte';
import { hygieneSource } from '../suggest/hygiene';
import { registerDiagnosticSource } from '../suggest/sources';
import { defaultSettings, settings } from '../state/settings.svelte';
import type { Diagnostic } from '../suggest/types';
import { applyAll, applyFix, canOpenQuickFix, diagnosticAt, diagnosticList, fixableCount, forgetSnapshots, ignoreOnce, mapFix, retainedHistory, walkDiagnostics } from './diagnostics';
import { ChangeSet } from '@codemirror/state';
import { createEditor, type EditorHandle } from './createEditor';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

/** A spelling source for the tests: every "teh" is a misspelling of "the". */
const spell = (doc: { sliceString(a: number, b: number): string; length: number }): Diagnostic[] => {
  const text = doc.sliceString(0, doc.length);
  const out: Diagnostic[] = [];
  for (const m of text.matchAll(/\bteh\b/g)) {
    out.push({ from: m.index!, to: m.index! + 3, kind: 'spelling', rule: 'spelling.misspelled', message: 'Not in the dictionary', fixes: [{ label: 'Change to “the”', safe: false, changes: [{ from: m.index!, to: m.index! + 3, insert: 'the' }] }] });
  }
  return out;
};

let host: HTMLElement;
let ed: EditorHandle | undefined;
let offs: Array<() => void>;
const make = (text: string, id = 'd1') => {
  ed = createEditor(host, text, { docId: id });
  return ed;
};
const ms = (n: number) => vi.advanceTimersByTimeAsync(n);
const marks = (kind?: string) => host.querySelectorAll(kind ? `.mf-diag-${kind}` : '.mf-diag').length;
const key = (view: EditorHandle['view'], k = 'a') => view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
/** CodeMirror counts a composition from its first change; the DOM event alone leaves it "just started", so the tests move it on. */
const compositionState = (view: EditorHandle['view']) => (view as unknown as { inputState: { composing: number } }).inputState;
function compose(view: EditorHandle['view']) {
  view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
  compositionState(view).composing = 1;
}
function endCompose(view: EditorHandle['view']) {
  compositionState(view).composing = -1;
  view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
}
/** One typed character at the end of the document, as the user would. */
function typeAtEnd(view: EditorHandle['view'], text: string) {
  key(view, text);
  const end = view.state.doc.length;
  view.dispatch({ changes: { from: end, insert: text }, selection: { anchor: end + text.length }, userEvent: 'input.type' });
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(settings, defaultSettings());
  mockIPC(() => null);
  host = document.createElement('div');
  document.body.append(host);
  offs = [registerDiagnosticSource({ id: 'hygiene', kind: 'hygiene', run: hygieneSource.run }), registerDiagnosticSource({ id: 'spell', kind: 'spelling', run: (doc) => spell(doc) })];
});
afterEach(() => {
  ed?.destroy();
  ed = undefined;
  host.remove();
  offs.forEach((off) => off());
  ignores.forget('d1');
  forgetSnapshots();
  clearMocks();
  vi.useRealTimers();
});

describe('when underlines appear', () => {
  it('draws the underline of its kind after the pause, with a mark in the gutter', async () => {
    make('say teh thing   \n\nmore\n');
    await ms(300);
    expect(marks()).toBe(0);
    await ms(150);
    expect(marks('spelling')).toBe(1);
    expect(marks('hygiene')).toBe(1);
    expect(host.querySelectorAll('.mf-diag-gutter .mf-gutter-bar').length).toBeGreaterThan(0);
    expect(host.querySelector('.mf-diag-spelling')!.textContent).toBe('teh');
  });

  it('shows nothing within 400 ms of a keystroke', async () => {
    const { view } = make('plain\n');
    await ms(450);
    typeAtEnd(view, ' teh ');
    await ms(399);
    expect(marks()).toBe(0);
    await ms(10);
    expect(marks('spelling')).toBe(1);
  });

  it('shows nothing during IME composition, and shows it when the composition ends', async () => {
    const { view } = make('plain\n');
    await ms(450);
    compose(view);
    view.dispatch({ changes: { from: view.state.doc.length, insert: ' teh ' }, selection: { anchor: view.state.doc.length + 5 }, userEvent: 'input.type.compose' });
    await ms(3000);
    expect(marks()).toBe(0);
    expect(host.querySelector('.mf-gutter-bulb')).toBeNull();
    endCompose(view);
    await ms(300);
    expect(marks()).toBe(0);
    await ms(200);
    expect(marks('spelling')).toBe(1);
  });

  it('shows nothing while the mouse is down for a selection drag', async () => {
    const { view } = make('plain teh here\n');
    view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    await ms(3000);
    expect(marks()).toBe(0);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await ms(450);
    expect(marks('spelling')).toBe(1);
  });

  it('puts at most 3 new underlines on the page per 10 s of typing, and the rest after a pause', async () => {
    const { view } = make('teh a teh b teh c teh d teh e teh f teh g teh h\n\nend');
    let seen = 0;
    for (let i = 0; i < 18; i++) {
      typeAtEnd(view, 'x');
      await ms(500);
      seen = marks('spelling');
      expect(seen).toBeLessThanOrEqual(3);
    }
    expect(seen).toBe(3);
    await ms(2000);
    expect(marks('spelling')).toBe(8);
  });

  it('never marks the word that has the caret; it is marked once the caret leaves', async () => {
    const { view } = make('say teh thing\n');
    view.dispatch({ selection: { anchor: 6 } });
    await ms(1000);
    expect(marks()).toBe(0);
    view.dispatch({ selection: { anchor: 13 } });
    await ms(450);
    expect(marks('spelling')).toBe(1);
  });

  it('does not mark the line being edited for hygiene until the caret leaves it', async () => {
    const { view } = make('first line\n\nsecond\n');
    await ms(450);
    key(view, ' ');
    view.dispatch({ changes: { from: 10, insert: '   ' }, selection: { anchor: 13 }, userEvent: 'input.type' });
    await ms(1000);
    expect(marks('hygiene')).toBe(0);
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    expect(marks('hygiene')).toBe(1);
  });
});

describe('fixes', () => {
  it('applies one fix as one undo step', async () => {
    const { view } = make('say teh thing and teh other\n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    const first = diagnosticList(view.state)[0]!;
    expect(applyFix(view, first.id)).toBe(true);
    expect(view.state.doc.toString()).toBe('say the thing and teh other\n');
    undo(view);
    expect(view.state.doc.toString()).toBe('say teh thing and teh other\n');
  });

  it('fixes every one of a kind in one transaction, one undo step', async () => {
    // a and b are one paragraph with hard breaks; only the line before the blank one is trailing whitespace.
    const { view } = make('a   \nb  \nc    \n\nd   \n\nteh\n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    const before = view.state.doc.toString();
    const n = applyAll(view, 'hygiene');
    expect(n).toBe(2);
    expect(view.state.doc.toString()).toBe('a   \nb  \nc\n\nd\n\nteh\n');
    undo(view);
    expect(view.state.doc.toString()).toBe(before);
  });

  it('keeps a fix at the right place after edits above it', async () => {
    const { view } = make('line   \n\nteh\n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    view.dispatch({ changes: { from: 0, insert: 'XX' } });
    const d = diagnosticList(view.state).find((x) => x.kind === 'hygiene')!;
    expect(applyFix(view, d.id)).toBe(true);
    expect(view.state.doc.toString()).toBe('XXline\n\nteh\n');
  });

  it('drops a diagnostic whose text was edited', async () => {
    const { view } = make('say teh thing\n');
    view.dispatch({ selection: { anchor: 13 } });
    await ms(450);
    expect(marks('spelling')).toBe(1);
    view.dispatch({ changes: { from: 5, insert: 'x' }, userEvent: 'input.type' });
    expect(diagnosticList(view.state)).toEqual([]);
  });
});

describe('walking and the lightbulb', () => {
  it('goes to the next and previous diagnostic, wrapping round, without opening anything', async () => {
    const { view } = make('one teh\n\ntwo   \n\nthree teh\n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    expect(diagnosticList(view.state).map((d) => d.kind)).toEqual(['spelling', 'hygiene', 'spelling']);
    view.dispatch({ selection: { anchor: 0 } });
    const heads: number[] = [];
    for (let i = 0; i < 4; i++) {
      walkDiagnostics(view, 1);
      heads.push(view.state.selection.main.head);
    }
    expect(heads).toEqual([4, 12, 23, 4]);
    const back: number[] = [];
    for (let i = 0; i < 3; i++) {
      walkDiagnostics(view, -1);
      back.push(view.state.selection.main.head);
    }
    expect(back).toEqual([23, 12, 4]);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(walkDiagnostics(make('nothing here\n').view, 1)).toBeNull();
  });

  it('shows the lightbulb when the caret is on a flagged range, and removes it when it leaves', async () => {
    const { view } = make('say teh thing\n\nplain\n');
    view.dispatch({ selection: { anchor: 13 } });
    await ms(450);
    expect(host.querySelector('.mf-gutter-bulb')).toBeNull();
    view.dispatch({ selection: { anchor: 5 } });
    await ms(450);
    expect(host.querySelector('.mf-gutter-bulb')).not.toBeNull();
    expect(diagnosticAt(view.state, 5)?.rule).toBe('spelling.misspelled');
    view.dispatch({ selection: { anchor: 16 } });
    await ms(450);
    expect(host.querySelector('.mf-gutter-bulb')).toBeNull();
  });

  it('leaves the lightbulb alone during composition', async () => {
    const { view } = make('say teh thing\n\nplain\n');
    view.dispatch({ selection: { anchor: 13 } });
    await ms(450);
    compose(view);
    view.dispatch({ selection: { anchor: 5 } });
    await ms(2000);
    expect(host.querySelector('.mf-gutter-bulb')).toBeNull();
    endCompose(view);
    await ms(450);
    expect(host.querySelector('.mf-gutter-bulb')).not.toBeNull();
  });
});

describe('ignores and switches', () => {
  it('ignore once hides that one occurrence only, for the session', async () => {
    const { view } = make('teh and teh\n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    expect(marks('spelling')).toBe(2);
    ignoreOnce(view, diagnosticList(view.state)[0]!.id);
    expect(marks('spelling')).toBe(1);
    await ms(450);
    expect(marks('spelling')).toBe(1);
    view.dispatch({ changes: { from: 0, to: 3, insert: 'teh' }, userEvent: 'input.type' });
    await ms(1000);
    expect(marks('spelling')).toBe(2);
  });

  it('ignoring a rule in this document hides it there', async () => {
    const { view } = make('teh and teh   \n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    expect(marks()).toBe(3);
    await ignores.ignoreRule('d1', null, 'spelling.misspelled');
    await ms(450);
    expect(marks('spelling')).toBe(0);
    expect(marks('hygiene')).toBe(1);
  });

  it('shows nothing of a rule that is turned off everywhere, a kind that is off, or when the level is Off', async () => {
    const { view } = make('teh and teh   \n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    expect(marks()).toBe(3);
    settings.suggestions.disabledRules = ['spelling.misspelled'];
    flushSync();
    await ms(450);
    expect(marks('spelling')).toBe(0);
    expect(marks('hygiene')).toBe(1);
    settings.suggestions.disabledRules = [];
    flushSync();
    await ms(450);
    expect(marks()).toBe(3);
    settings.suggestions.kinds.hygiene = false;
    flushSync();
    await ms(450);
    expect(marks('hygiene')).toBe(0);
    settings.suggestions.kinds.hygiene = true;
    settings.suggestions.intensity = 'off';
    flushSync();
    await ms(450);
    expect(marks()).toBe(0);
    expect(host.querySelector('.mf-diag-gutter')).toBeNull();
    settings.suggestions.intensity = 'quiet';
    flushSync();
    await ms(900);
    expect(marks()).toBe(3);
  });

  it('leaves style hints for Helpful', async () => {
    const off = registerDiagnosticSource({
      id: 'longish',
      kind: 'style',
      run: (doc): Diagnostic[] => (doc.length > 0 ? [{ from: 0, to: 4, kind: 'style', rule: 'style.test', message: 'Style', fixes: [] }] : []),
    });
    try {
      const { view } = make('word more\n');
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      await ms(450);
      expect(marks('style')).toBe(0);
      settings.suggestions.intensity = 'helpful';
      flushSync();
      await ms(450);
      expect(marks('style')).toBe(1);
    } finally {
      off();
    }
  });
});

describe('fix-all applies only safe fixes (R89)', () => {
  it('leaves a hard line break of three spaces alone, and the document intact', async () => {
    const { view } = make('first   \nsecond\n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    expect(marks('hygiene')).toBe(0);
    const before = view.state.doc.toString();
    expect(applyAll(view, 'hygiene')).toBe(0);
    expect(view.state.doc.toString()).toBe(before);
    expect(undo(view)).toBe(false);
  });

  it('removes the whitespace that is not a hard break and keeps the one that is', async () => {
    const { view } = make('first   \nsecond   \n\nthird   \n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    expect(applyAll(view, 'hygiene')).toBe(2);
    expect(view.state.doc.toString()).toBe('first   \nsecond\n\nthird\n');
  });

  it('does not apply a fix that is not marked safe, though it can still be chosen one at a time', async () => {
    const off = registerDiagnosticSource({
      id: 'rewrite',
      kind: 'hygiene',
      run: (doc): Diagnostic[] => {
        const at = doc.toString().indexOf('foo');
        return at < 0 ? [] : [{ from: at, to: at + 3, kind: 'hygiene', rule: 'test.rewrite', message: 'Rewrite', fixes: [{ label: 'Use bar', safe: false, changes: [{ from: at, to: at + 3, insert: 'bar' }] }] }];
      },
    });
    try {
      const { view } = make('foo here\n\nplain\n');
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      await ms(450);
      expect(marks('hygiene')).toBe(1);
      expect(fixableCount(view.state, 'hygiene')).toBe(0);
      expect(applyAll(view, 'hygiene')).toBe(0);
      expect(view.state.doc.toString()).toBe('foo here\n\nplain\n');
      expect(applyFix(view, diagnosticList(view.state)[0]!.id)).toBe(true);
      expect(view.state.doc.toString()).toBe('bar here\n\nplain\n');
    } finally {
      off();
    }
  });

  it('spelling fixes are not safe: fix-all of spelling does nothing', async () => {
    const { view } = make('say teh thing\n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    expect(marks('spelling')).toBe(1);
    expect(applyAll(view, 'spelling')).toBe(0);
  });

  it('the non-portable syntax is a hint with no fix to offer', async () => {
    const { view } = make('a ==mark== b\n\nplain\n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    const list = diagnosticList(view.state);
    expect(list.map((d) => d.rule)).toEqual(['hygiene.non-portable']);
    expect(list[0]!.fixes).toEqual([]);
    expect(applyAll(view, 'hygiene')).toBe(0);
  });
});

describe('the menu is asked for explicitly (R88), and held to the composition and drag rules', () => {
  it('is served right after a keystroke, but not during composition or a drag', async () => {
    const { view } = make('plain\n');
    await ms(450);
    key(view, 'a');
    expect(canOpenQuickFix(view)).toBe(true);
    compose(view);
    expect(canOpenQuickFix(view)).toBe(false);
    endCompose(view);
    expect(canOpenQuickFix(view)).toBe(true);
    view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    expect(canOpenQuickFix(view)).toBe(false);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(canOpenQuickFix(view)).toBe(true);
  });
});

describe('composition is read from the editor, the events are hints', () => {
  const typeComposed = (view: EditorHandle['view']) =>
    view.dispatch({ changes: { from: view.state.doc.length, insert: ' teh ' }, selection: { anchor: view.state.doc.length + 5 }, userEvent: 'input.type.compose' });

  it('a composition cut off by a blur, with no compositionend, does not stall suggestions', async () => {
    const { view } = make('plain\n');
    await ms(450);
    compose(view);
    typeComposed(view);
    await ms(3000);
    expect(marks()).toBe(0);
    view.contentDOM.dispatchEvent(new FocusEvent('blur'));
    await ms(600);
    expect(marks('spelling')).toBe(1);
  });

  it('a compositionend that never comes does not stall suggestions once the editor says it is over', async () => {
    const { view } = make('plain\n');
    await ms(450);
    compose(view);
    typeComposed(view);
    await ms(3000);
    expect(marks()).toBe(0);
    compositionState(view).composing = -1;
    await ms(1500);
    expect(marks('spelling')).toBe(1);
  });

  it('a compositionstart the editor never confirms holds back suggestions for a moment only', async () => {
    const { view } = make('plain\n');
    await ms(450);
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    typeComposed(view);
    await ms(700);
    expect(marks()).toBe(0);
    await ms(1500);
    expect(marks('spelling')).toBe(1);
  });

  it('takes a mark off the page only after the composition that began while it was being looked at', async () => {
    let gate: (() => void) | null = null;
    let answer = true;
    const off = registerDiagnosticSource({
      id: 'flip',
      kind: 'style',
      run: async (doc): Promise<Diagnostic[]> => {
        if (!answer) await new Promise<void>((resolve) => (gate = resolve));
        return doc.length > 0 && answer ? [{ from: 0, to: 4, kind: 'style', rule: 'style.flip', message: 'Style', fixes: [] }] : [];
      },
    });
    settings.suggestions.intensity = 'helpful';
    try {
      const { view } = make('word more\n');
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      await ms(450);
      expect(marks('style')).toBe(1);
      answer = false;
      typeAtEnd(view, 'x');
      await ms(450);
      expect(gate).not.toBeNull();
      compose(view);
      gate!();
      await ms(50);
      expect(marks('style')).toBe(1);
      endCompose(view);
      await ms(450);
      expect(marks('style')).toBe(0);
    } finally {
      off();
    }
  });
});

describe('the release poll', () => {
  it('goes idle when what is held waits for the caret, and a caret move releases it', async () => {
    const { view } = make('first line\n\nsecond\n');
    await ms(450);
    key(view, ' ');
    view.dispatch({ changes: { from: 10, insert: '   ' }, selection: { anchor: 13 }, userEvent: 'input.type' });
    await ms(1000);
    expect(marks('hygiene')).toBe(0);
    await ms(5000);
    expect(vi.getTimerCount()).toBe(0);
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    expect(marks('hygiene')).toBe(1);
  });

  it('keeps going while what is held waits for the rate limit', async () => {
    const { view } = make('teh a teh b teh c teh d teh e\n\nend');
    for (let i = 0; i < 4; i++) {
      typeAtEnd(view, 'x');
      await ms(500);
    }
    expect(marks('spelling')).toBe(3);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await ms(2500);
    expect(marks('spelling')).toBe(5);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('switching documents', () => {
  it('does not look at a document again when it comes back unchanged, and does when it changed', async () => {
    const runs: number[] = [];
    const off = registerDiagnosticSource({ id: 'count', kind: 'hygiene', run: (_doc, changed): Diagnostic[] => (runs.push(changed.length), []) });
    try {
      const e = make('a   \n\nb\n');
      e.view.dispatch({ selection: { anchor: e.view.state.doc.length } });
      await ms(450);
      expect(marks('hygiene')).toBe(1);
      e.setDocument('d2', 'other\n');
      await ms(450);
      const afterOther = runs.length;
      e.setDocument('d1', 'a   \n\nb\n');
      await ms(450);
      expect(runs.length).toBe(afterOther);
      expect(marks('hygiene')).toBe(1);
      e.setDocument('d2', 'other\n');
      await ms(450);
      const beforeChange = runs.length;
      e.setDocument('d1', 'a   \n\nb\nmore\n');
      await ms(450);
      expect(runs.length).toBeGreaterThan(beforeChange);
      expect(marks('hygiene')).toBe(1);
    } finally {
      off();
      ignores.forget('d2');
    }
  });

  it('keeps what it found while the document was away: diagnostics held for later still appear', async () => {
    const e = make('first line\n\nsecond\n');
    await ms(450);
    key(e.view, ' ');
    e.view.dispatch({ changes: { from: 10, insert: '   ' }, selection: { anchor: 13 }, userEvent: 'input.type' });
    await ms(1000);
    expect(marks('hygiene')).toBe(0);
    const text = e.getText();
    e.setDocument('d2', 'other\n');
    await ms(450);
    e.setDocument('d1', text);
    e.view.dispatch({ selection: { anchor: e.view.state.doc.length } });
    await ms(450);
    expect(marks('hygiene')).toBe(1);
    ignores.forget('d2');
  });

  it('remembers only the last 8 documents', async () => {
    const runs: string[] = [];
    const off = registerDiagnosticSource({ id: 'count', kind: 'hygiene', run: (doc): Diagnostic[] => (runs.push(doc.toString()), []) });
    try {
      const e = make('doc 1\n');
      await ms(450);
      for (let n = 2; n <= 10; n++) {
        e.setDocument(`d${n}`, `doc ${n}\n`);
        await ms(450);
      }
      const before = runs.length;
      e.setDocument('d10', 'doc 10\n');
      e.setDocument('d9', 'doc 9\n');
      await ms(450);
      expect(runs.length).toBe(before);
      e.setDocument('d1', 'doc 1\n');
      await ms(450);
      expect(runs.length).toBe(before + 1);
    } finally {
      off();
      for (let n = 2; n <= 10; n++) ignores.forget(`d${n}`);
    }
  });
});

describe('fixes follow the text, each edit on its own (minor 7)', () => {
  const twoPlaces = () =>
    registerDiagnosticSource({
      id: 'two',
      kind: 'hygiene',
      run: (doc): Diagnostic[] => {
        const text = doc.toString();
        const a = text.indexOf('AAA');
        const c = text.indexOf('CCC');
        if (a < 0 || c < 0) return [];
        return [
          {
            from: a,
            to: a + 3,
            kind: 'hygiene',
            rule: 'test.two',
            message: 'Two places',
            fixes: [{ label: 'Both', safe: true, changes: [{ from: a, to: a + 3, insert: 'X' }, { from: c, to: c + 3, insert: 'Y' }] }],
          },
        ];
      },
    });

  it('moves a change outside the diagnostic by what happened before it, not by what happened at the diagnostic', async () => {
    const off = twoPlaces();
    try {
      const { view } = make('AAA bbb CCC\n\nend\n');
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      await ms(450);
      const d = diagnosticList(view.state).find((x) => x.rule === 'test.two')!;
      expect(d).toBeTruthy();
      view.dispatch({ changes: { from: 5, insert: 'zz' }, userEvent: 'input.type' });
      expect(applyFix(view, diagnosticList(view.state).find((x) => x.rule === 'test.two')!.id)).toBe(true);
      expect(view.state.doc.toString()).toBe('X bzzbb Y\n\nend\n');
    } finally {
      off();
    }
  });

  it('follows an edit above the diagnostic too', async () => {
    const off = twoPlaces();
    try {
      const { view } = make('pre AAA bbb CCC\n\nend\n');
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      await ms(450);
      view.dispatch({ changes: { from: 0, insert: '12' }, userEvent: 'input.type' });
      expect(applyFix(view, diagnosticList(view.state).find((x) => x.rule === 'test.two')!.id)).toBe(true);
      expect(view.state.doc.toString()).toBe('12pre X bbb Y\n\nend\n');
    } finally {
      off();
    }
  });

  it('drops the fix when an edit lands in the text it was going to change, keeping the diagnostic', async () => {
    const off = twoPlaces();
    try {
      const { view } = make('AAA bbb CCC\n\nend\n');
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      await ms(450);
      view.dispatch({ changes: { from: 9, to: 10, insert: 'c' }, userEvent: 'input.type' });
      const d = diagnosticList(view.state).find((x) => x.rule === 'test.two')!;
      expect(d).toBeTruthy();
      expect(d.fixes).toEqual([]);
      expect(applyFix(view, d.id)).toBe(false);
    } finally {
      off();
    }
  });

  describe('mapFix', () => {
    const fix = { label: 'f', safe: true, changes: [{ from: 2, to: 4, insert: 'x' }, { from: 10, to: 10, insert: 'y' }] };
    const set = (text: string, changes: Array<{ from: number; to?: number; insert?: string }>) => ChangeSet.of(changes, text.length);
    it('moves each edit through the change on its own', () => {
      const moved = mapFix(fix, set('0123456789ABCDEF', [{ from: 6, insert: 'zz' }]))!;
      expect(moved.changes).toEqual([{ from: 2, to: 4, insert: 'x' }, { from: 12, to: 12, insert: 'y' }]);
      expect(mapFix(fix, set('0123456789ABCDEF', [{ from: 0, insert: 'abc' }]))!.changes.map((c) => c.from)).toEqual([5, 13]);
    });
    it('is stale when an edit touches what a change replaces, or sits inside it', () => {
      expect(mapFix(fix, set('0123456789ABCDEF', [{ from: 3, to: 5 }]))).toBeNull();
      expect(mapFix(fix, set('0123456789ABCDEF', [{ from: 3, insert: 'q' }]))).toBeNull();
      expect(mapFix(fix, set('0123456789ABCDEF', [{ from: 8, to: 12 }]))).toBeNull();
    });
    it('is not stale when an edit only touches its edge', () => {
      expect(mapFix(fix, set('0123456789ABCDEF', [{ from: 4, insert: 'q' }]))).not.toBeNull();
      expect(mapFix(fix, set('0123456789ABCDEF', [{ from: 0, to: 2 }]))!.changes[0]).toEqual({ from: 0, to: 2, insert: 'x' });
    });
  });
});

describe('history kept for fixes stays bounded', () => {
  it('a diagnostic that lives through 1000 edits holds on to a few steps only, and its fix still lands right', async () => {
    const off = registerDiagnosticSource({
      id: 'two',
      kind: 'hygiene',
      run: (doc): Diagnostic[] => {
        const text = doc.toString();
        const a = text.indexOf('AAA');
        const c = text.indexOf('CCC');
        return a < 0 || c < 0
          ? []
          : [{ from: a, to: a + 3, kind: 'hygiene', rule: 'test.two', message: 'Two places', fixes: [{ label: 'Both', safe: true, changes: [{ from: a, to: a + 3, insert: 'X' }, { from: c, to: c + 3, insert: 'Y' }] }] }];
      },
    });
    try {
      const { view } = make('AAA bbb CCC\n\nend\n');
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      await ms(450);
      expect(diagnosticList(view.state).some((d) => d.rule === 'test.two')).toBe(true);
      for (let i = 0; i < 1000; i++) view.dispatch({ changes: { from: view.state.doc.length, insert: 'x' } });
      expect(retainedHistory(view.state)).toBeLessThanOrEqual(64);
      expect(applyFix(view, diagnosticList(view.state).find((d) => d.rule === 'test.two')!.id)).toBe(true);
      expect(view.state.doc.toString().startsWith('X bbb Y\n\nend\n')).toBe(true);
    } finally {
      off();
    }
  });
});

import { undo } from '@codemirror/commands';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { ignores } from '../suggest/engine.svelte';
import { hygieneSource } from '../suggest/hygiene';
import { registerDiagnosticSource } from '../suggest/sources';
import { defaultSettings, settings } from '../state/settings.svelte';
import type { Diagnostic } from '../suggest/types';
import { applyAll, applyFix, diagnosticAt, diagnosticList, ignoreOnce, walkDiagnostics } from './diagnostics';
import { createEditor, type EditorHandle } from './createEditor';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

/** A spelling source for the tests: every "teh" is a misspelling of "the". */
const spell = (doc: { sliceString(a: number, b: number): string; length: number }): Diagnostic[] => {
  const text = doc.sliceString(0, doc.length);
  const out: Diagnostic[] = [];
  for (const m of text.matchAll(/\bteh\b/g)) {
    out.push({ from: m.index!, to: m.index! + 3, kind: 'spelling', rule: 'spelling.misspelled', message: 'Not in the dictionary', fixes: [{ label: 'Change to “the”', changes: [{ from: m.index!, to: m.index! + 3, insert: 'the' }] }] });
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
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    view.dispatch({ changes: { from: view.state.doc.length, insert: ' teh ' }, selection: { anchor: view.state.doc.length + 5 }, userEvent: 'input.type.compose' });
    await ms(3000);
    expect(marks()).toBe(0);
    expect(host.querySelector('.mf-gutter-bulb')).toBeNull();
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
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
    const { view } = make('a   \nb  \nc    \n\nteh\n');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    await ms(450);
    const before = view.state.doc.toString();
    const n = applyAll(view, 'hygiene');
    expect(n).toBe(2);
    expect(view.state.doc.toString()).toBe('a\nb  \nc\n\nteh\n');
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
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    view.dispatch({ selection: { anchor: 5 } });
    await ms(2000);
    expect(host.querySelector('.mf-gutter-bulb')).toBeNull();
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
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

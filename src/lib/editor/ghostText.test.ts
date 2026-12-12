import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorView } from '@codemirror/view';
import { createEditor, type EditorHandle } from './createEditor';
import { acceptGhost, ghostContext, GHOST_PAUSE_MS, type GhostEnv } from './ghostText';
import { defaultSettings, settings } from '../state/settings.svelte';
import { subscribeSurface, visibleSurface } from '../suggest/surfaces';
import type { AiRun, RunHandlers } from '../ai/run';
import { make } from './editorTestUtil';

interface Fake extends AiRun {
  h: RunHandlers;
  payload: unknown;
  cancel: ReturnType<typeof vi.fn> & (() => void);
}
let runs: Fake[];
let host: HTMLElement;
let ed: EditorHandle;
let env: GhostEnv;
let ready: { profileId: string; origin: string } | null;
let listeners: Set<() => void>;
let guards: unknown[];
let editable: boolean;

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(settings, defaultSettings());
  settings.suggestions.intensity = 'helpful';
  runs = [];
  ready = { profileId: 'q', origin: 'https://api.anthropic.com' };
  listeners = new Set();
  guards = [];
  editable = true;
  env = {
    ready: () => ready,
    fresh: async () => {},
    editable: () => editable,
    docPath: () => 'C:/docs/g.md',
    subscribe: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    run: (profileId, action, payload, h, guard) => {
      guards.push(guard);
      const r = { h, payload, active: true, cancel: vi.fn() } as unknown as Fake;
      runs.push(r);
      expect(profileId).toBe('q');
      expect(action).toBe('ghost');
      return r;
    },
  };
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  ed?.destroy();
  host.remove();
  vi.useRealTimers();
});

const open = (doc: string, opts: { largeFile?: number } = {}) => {
  ed = createEditor(host, doc, { docId: 'g', ghostEnv: env, largeFileThreshold: opts.largeFile });
  ed.view.focus();
  ed.view.dispatch({ selection: { anchor: doc.length } });
  return ed.view;
};
const type = (view: EditorView, text: string) => view.dispatch({ changes: { from: view.state.doc.length, insert: text }, selection: { anchor: view.state.doc.length + text.length }, userEvent: 'input.type' });
const pause = async (ms = GHOST_PAUSE_MS) => void (await vi.advanceTimersByTimeAsync(ms));
const ghostShown = () => host.querySelector('.mf-ghost')?.textContent ?? null;
const PROSE = 'The morning light came slowly across the quiet harbour.';

describe('when ghost text may ask', () => {
  it('asks after a 1.2 s pause at the end of a prose paragraph, sending the paragraph and what came before', async () => {
    const view = open('# Notes\n\nEarlier paragraph here.\n\n' + PROSE.slice(0, -1));
    type(view, '.');
    await pause(GHOST_PAUSE_MS - 100);
    expect(runs).toHaveLength(0);
    await pause(100);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.payload).toMatchObject({ text: PROSE, headingPath: ['Notes'] });
    expect((runs[0]!.payload as { before: string }).before).toBe('# Notes\n\nEarlier paragraph here.\n\n' + PROSE);
  });

  it('shows nothing in Quiet or Off, and sends nothing', async () => {
    for (const level of ['quiet', 'off'] as const) {
      settings.suggestions.intensity = level;
      const view = open(PROSE.slice(0, -1));
      type(view, '.');
      await pause(3000);
      expect(runs, level).toHaveLength(0);
      ed.destroy();
    }
  });

  it('stays silent with no Quick profile, an unacknowledged origin or never-send on (the gate says no)', async () => {
    ready = null;
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause(3000);
    expect(runs).toHaveLength(0);
  });

  it('stays silent when the AI kind is off, the editor is read-only or in a large file', async () => {
    settings.suggestions.kinds.ai = false;
    let view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause(3000);
    expect(runs).toHaveLength(0);
    ed.destroy();
    settings.suggestions.kinds.ai = true;

    editable = false;
    view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause(3000);
    expect(runs).toHaveLength(0);
    ed.destroy();
    editable = true;

    view = open(PROSE.slice(0, -1), { largeFile: 10 });
    type(view, '.');
    await pause(3000);
    expect(runs).toHaveLength(0);
  });

  it('not in a code block, front matter, math, a table, a heading or on a bare list marker', () => {
    const at = (spec: string) => ghostContext(make(spec));
    expect(at(PROSE + '|')).not.toBeNull();
    expect(at('```js\nconst a = 1; const b = 2; const c = 3;|\n```')).toBeNull();
    expect(at('    indented code that is long enough here|')).toBeNull();
    expect(at('---\ntitle: A fairly long front matter value here|\n---\n\nBody.')).toBeNull();
    expect(at('$$\nx = y + z plus some more words here|\n$$')).toBeNull();
    expect(at('Text with $inline math that is still open and long|')).toBeNull();
    expect(at('| a | b | c |\n|---|---|---|\n| one two three four | five | six|')).toBeNull();
    expect(at('# A heading with several words in it|')).toBeNull();
    expect(at('- |')).toBeNull();
    expect(at('1. |')).toBeNull();
    expect(at('- [ ] |')).toBeNull();
    expect(at('- ' + PROSE + '|')).not.toBeNull();
    expect(at('> ' + PROSE + '|')).not.toBeNull();
  });

  it('only at the end of the paragraph, with an empty selection, and not on a very short one', () => {
    const at = (spec: string) => ghostContext(make(spec));
    expect(at('The morning light came| slowly across the quiet harbour.')).toBeNull();
    expect(at('First line of it here.|\nSecond line of the same paragraph.')).toBeNull();
    expect(at('«The morning light came slowly» across the harbour.')).toBeNull();
    expect(at('Hi there|')).toBeNull();
    expect(at('Line one of it here.\nLine two of the paragraph ends here.|')).not.toBeNull();
    expect(at(PROSE + '\n\n|')).toBeNull();
  });

  it('asks once per paragraph until a new sentence end is typed in it', async () => {
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause();
    expect(runs).toHaveLength(1);
    runs[0]!.h.onError({ kind: 'network', message: 'x' });
    // The same paragraph, a word more: no new request.
    type(view, ' And');
    await pause();
    expect(runs).toHaveLength(1);
    type(view, ' more');
    await pause();
    expect(runs).toHaveLength(1);
    // A new sentence end: the paragraph may ask again.
    type(view, ' words here today.');
    await pause();
    expect(runs).toHaveLength(2);
    // Another paragraph asks at once.
    type(view, '\n\nA brand new paragraph starts right here.');
    await pause();
    expect(runs).toHaveLength(3);
  });

  it('not during composition, and a composition cancels a pending ask', async () => {
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    await pause(3000);
    expect(runs).toHaveLength(0);
    type(view, ' more');
    await pause();
    expect(runs).toHaveLength(0);
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    type(view, ' now.');
    await pause();
    expect(runs).toHaveLength(1);
  });
});

describe('what shows and what cancels', () => {
  async function asked() {
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause();
    return view;
  }

  it('shows the text as a grey widget once the first word has arrived, not before', async () => {
    await asked();
    runs[0]!.h.onText('Gulls');
    expect(ghostShown()).toBeNull();
    runs[0]!.h.onText('Gulls circled');
    expect(ghostShown()).toBe(' Gulls circled');
    expect(visibleSurface()?.kind).toBe('ghost');
    runs[0]!.h.onText('Gulls circled over the water.');
    expect(ghostShown()).toBe(' Gulls circled over the water.');
    expect(ed.getText()).toBe(PROSE);
  });

  it('typing cancels the request and hides the ghost', async () => {
    const view = await asked();
    runs[0]!.h.onText('Gulls circled over');
    expect(ghostShown()).not.toBeNull();
    type(view, 'x');
    expect(runs[0]!.cancel).toHaveBeenCalledTimes(1);
    expect(ghostShown()).toBeNull();
    expect(visibleSurface()).toBeNull();
    // What still arrives from that run is ignored.
    runs[0]!.h.onText('Gulls circled over the water');
    expect(ghostShown()).toBeNull();
  });

  it('a selection change, blur and composition cancel it too', async () => {
    let view = await asked();
    runs[0]!.h.onText('Gulls circled over');
    view.dispatch({ selection: { anchor: 3 } });
    expect(runs[0]!.cancel).toHaveBeenCalled();
    expect(ghostShown()).toBeNull();
    ed.destroy();

    view = await asked();
    const n = runs.length - 1;
    view.contentDOM.dispatchEvent(new FocusEvent('blur'));
    expect(runs[n]!.cancel).toHaveBeenCalled();
    ed.destroy();

    view = await asked();
    const k = runs.length - 1;
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    expect(runs[k]!.cancel).toHaveBeenCalled();
  });

  it('a tab switch (the editor takes another document) cancels and hides', async () => {
    await asked();
    runs[0]!.h.onText('Gulls circled over');
    expect(visibleSurface()?.kind).toBe('ghost');
    ed.setDocument('other', 'Another document.');
    expect(runs[0]!.cancel).toHaveBeenCalled();
    expect(visibleSurface()).toBeNull();
    expect(ghostShown()).toBeNull();
  });

  it('a refusal or error mid-stream discards the text silently', async () => {
    await asked();
    runs[0]!.h.onText('Gulls circled over');
    expect(ghostShown()).not.toBeNull();
    runs[0]!.h.onError({ kind: 'refused', message: 'declined' });
    expect(ghostShown()).toBeNull();
    expect(visibleSurface()).toBeNull();
    expect(document.body.textContent).not.toMatch(/declined/);
  });

  it('a done with a short reply still shows it', async () => {
    await asked();
    runs[0]!.h.onDone('Yes.');
    expect(ghostShown()).toBe(' Yes.');
  });

  it('ignores chunks of a superseded request', async () => {
    const view = await asked();
    runs[0]!.h.onText('First reply words');
    type(view, ' And this is new.');
    await pause();
    expect(runs).toHaveLength(2);
    runs[0]!.h.onText('First reply words and late chunk');
    expect(ghostShown()).toBeNull();
    runs[1]!.h.onText('Second reply words');
    expect(ghostShown()).toBe(' Second reply words');
  });

  it('drops a reply that is more than the next paragraph, and its leading blank lines', async () => {
    await asked();
    runs[0]!.h.onText('\n\nGulls circled over.\n\nAnd then a second paragraph appears');
    expect(ghostShown()).toBe(' Gulls circled over.');
  });
});

describe('the keys', () => {
  async function shown() {
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause();
    runs[0]!.h.onText('Gulls circled over the water. And more');
    return view;
  }
  const key = (view: EditorView, init: KeyboardEventInit) => view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));

  it('Tab accepts all of it as one input.ai transaction, one undo step', async () => {
    const view = await shown();
    const { undo } = await import('@codemirror/commands');
    key(view, { key: 'Tab' });
    expect(ed.getText()).toBe(PROSE + ' Gulls circled over the water. And more');
    expect(ghostShown()).toBeNull();
    expect(visibleSurface()).toBeNull();
    expect(runs[0]!.cancel).toHaveBeenCalled();
    expect(view.state.selection.main.head).toBe(view.state.doc.length);
    expect(undo(view)).toBe(true);
    expect(ed.getText()).toBe(PROSE);
  });

  it('Ctrl+Right accepts one word and keeps the rest showing', async () => {
    const view = await shown();
    key(view, { key: 'ArrowRight', ctrlKey: true });
    expect(ed.getText()).toBe(PROSE + ' Gulls');
    expect(ghostShown()).toBe(' circled over the water. And more');
    expect(visibleSurface()?.kind).toBe('ghost');
    key(view, { key: 'ArrowRight', ctrlKey: true });
    expect(ed.getText()).toBe(PROSE + ' Gulls circled');
    expect(ghostShown()).toBe(' over the water. And more');
    // A request is not made again for what was accepted.
    await pause(5000);
    expect(runs).toHaveLength(1);
  });

  it('the last word accepted leaves no ghost', async () => {
    const view = await shown();
    for (let i = 0; i < 7; i++) key(view, { key: 'ArrowRight', ctrlKey: true });
    expect(ed.getText()).toBe(PROSE + ' Gulls circled over the water. And more');
    expect(ghostShown()).toBeNull();
    expect(visibleSurface()).toBeNull();
  });

  it('Esc dismisses it, cancels the request and does not ask again for that paragraph', async () => {
    const view = await shown();
    key(view, { key: 'Escape' });
    expect(ghostShown()).toBeNull();
    expect(ed.getText()).toBe(PROSE);
    expect(runs[0]!.cancel).toHaveBeenCalled();
    await pause(5000);
    expect(runs).toHaveLength(1);
  });

  it('Tab keeps indenting when no ghost is showing', () => {
    const view = open('- first item here');
    expect(visibleSurface()).toBeNull();
    key(view, { key: 'Tab' });
    expect(ed.getText()).toBe('  - first item here');
  });

  it('accepting a ghost that has not finished streaming takes what is there and stops the request', async () => {
    const view = await shown();
    expect(acceptGhost(view)).toBe(true);
    expect(runs[0]!.cancel).toHaveBeenCalled();
    runs[0]!.h.onText('late');
    expect(ed.getText()).toBe(PROSE + ' Gulls circled over the water. And more');
  });
});

describe('the surface', () => {
  it('is one floating surface: a completion popover going up takes the ghost away', async () => {
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause();
    runs[0]!.h.onText('Gulls circled over');
    expect(visibleSurface()?.kind).toBe('ghost');
    const { showSurface } = await import('../suggest/surfaces');
    const off = showSurface({ kind: 'completion', dismiss() {} });
    expect(ghostShown()).toBeNull();
    expect(runs[0]!.cancel).toHaveBeenCalled();
    off();
  });

  it('tells the listeners when it comes and goes', async () => {
    const seen: Array<string | undefined> = [];
    const stop = subscribeSurface(() => seen.push(visibleSurface()?.kind));
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause();
    runs[0]!.h.onText('Gulls circled over');
    type(view, 'x');
    stop();
    expect(seen).toEqual(['ghost', undefined]);
  });
});

describe('never send and the settings change under it', () => {
  const settle = async () => void (await vi.advanceTimersByTimeAsync(0));

  it('a pending timer does not ask once the gate says no (never send turned on during the pause)', async () => {
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause(GHOST_PAUSE_MS - 300);
    ready = null;
    listeners.forEach((cb) => cb());
    await pause(1000);
    expect(runs).toHaveLength(0);
  });

  it('a request being made while the profiles are read does not go out once the gate says no', async () => {
    let release: () => void = () => {};
    env.fresh = () => new Promise<void>((r) => (release = r));
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause();
    ready = null;
    listeners.forEach((cb) => cb());
    release();
    await settle();
    expect(runs).toHaveLength(0);
  });

  it('a run in progress is cancelled and the ghost never shows', async () => {
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause();
    expect(runs).toHaveLength(1);
    ready = null;
    listeners.forEach((cb) => cb());
    expect(runs[0]!.cancel).toHaveBeenCalled();
    runs[0]!.h.onText('Gulls circled over ');
    await settle();
    expect(ghostShown()).toBeNull();
  });

  it('a visible ghost goes when the gate says no', async () => {
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause();
    runs[0]!.h.onText('Gulls circled over ');
    await settle();
    expect(ghostShown()).not.toBeNull();
    ready = null;
    listeners.forEach((cb) => cb());
    expect(ghostShown()).toBeNull();
    expect(visibleSurface()).toBeNull();
  });

  it('the request carries the document path and the origin the gate named', async () => {
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause();
    expect(guards[0]).toEqual({ docPath: 'C:/docs/g.md', origin: 'https://api.anthropic.com' });
  });

  it('Tab does nothing when the editor became read-only while a ghost was showing', async () => {
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause();
    runs[0]!.h.onText('Gulls circled over ');
    await settle();
    editable = false;
    expect(acceptGhost(view)).toBe(false);
    expect(ed.getText()).toBe(PROSE);
  });

  it('does not ask when the editor became read-only while the profiles were read', async () => {
    let release: () => void = () => {};
    env.fresh = () => new Promise<void>((r) => (release = r));
    const view = open(PROSE.slice(0, -1));
    type(view, '.');
    await pause();
    editable = false;
    release();
    await settle();
    expect(runs).toHaveLength(0);
  });
});

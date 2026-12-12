import { undo } from '@codemirror/commands';
import { clearMocks } from '@tauri-apps/api/mocks';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveEditor } from '../editor/active';
import { createEditor, type EditorHandle } from '../editor/createEditor';
import { mockBackend, settle } from '../shell/backstage/testSupport';
import { documents } from '../state/documents.svelte';
import { defaultSettings, loadSettings, settings } from '../state/settings.svelte';
import { ui } from '../state/ui.svelte';
import { ignores } from '../suggest/engine.svelte';
import type { ProfileView } from './api';
import { acceptCard, card, cancelForSwitch, discardCard, retryCard, runAction, sendCard, startAssist, type ActionDef } from './assist.svelte';
import { DOC_CAP } from './payload';
import { refreshProfiles } from './gate';
import { startRun, type AiRun, type RunHandlers } from './run';

vi.mock('./run', async (orig) => ({ ...(await orig<typeof import('./run')>()), startRun: vi.fn() }));

interface Fake extends AiRun {
  h: RunHandlers;
  profileId: string;
  action: string;
  payload: import('./run').AiPayload;
  cancel: AiRun['cancel'] & ReturnType<typeof vi.fn>;
}
let runs: Fake[];
let host: HTMLElement;
let ed: EditorHandle;
let stop: () => void;

const profile = (over: Partial<ProfileView> = {}): ProfileView => ({
  id: 'w', name: 'Work', preset: 'anthropic', wire: 'anthropicMessages', baseUrl: 'https://api.anthropic.com/v1', model: 'm',
  auth: { kind: 'default' }, keyRef: 'k', extraHeaders: {}, extraBody: null, fallbacks: true, hasKey: true, ...over,
});

async function setup(doc: string, opts: { acknowledged?: string[]; profiles?: ProfileView[]; quality?: string | null } = {}): Promise<void> {
  const d = defaultSettings();
  mockBackend(
    { ai_profiles_list: () => opts.profiles ?? [profile()] },
    { ai: { ...d.ai, qualityProfile: opts.quality === undefined ? 'w' : opts.quality, acknowledged: opts.acknowledged ?? ['https://api.anthropic.com'] } },
  );
  await loadSettings();
  await refreshProfiles();
  documents.reset();
  ui.mode = 'markdown';
  ui.locked = false;
  host = document.createElement('div');
  document.body.append(host);
  ed = createEditor(host, doc, { docId: documents.active.id, label: 'Document' });
  setActiveEditor(ed);
  documents.bar = null;
  runs = [];
  vi.mocked(startRun).mockImplementation((profileId, action, payload, h) => {
    const r = { h, profileId, action, payload, active: true, cancel: vi.fn() } as unknown as Fake;
    runs.push(r);
    return r;
  });
}

afterEach(() => {
  stop?.();
  discardCard(false);
  setActiveEditor(null);
  ed?.destroy();
  host?.remove();
  clearMocks();
  vi.mocked(startRun).mockReset();
});

const IMPROVE: ActionDef = { titleKey: 'assist.improve', action: 'improve', mode: 'replace' };
const SUMMARISE: ActionDef = { titleKey: 'assist.summarise', action: 'summarise', mode: 'below' };
const select = (from: number, to: number) => ed.view.dispatch({ selection: { anchor: from, head: to } });

describe('a rewrite card', () => {
  it('asks the Quality profile with the selection and its heading path, and streams into the card', async () => {
    await setup('# Guide\n\n## Setup\n\nFirst chosen words here.');
    select(ed.getText().indexOf('chosen'), ed.getText().indexOf('chosen') + 'chosen words'.length);
    await runAction(IMPROVE);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ profileId: 'w', action: 'improve' });
    expect(runs[0]!.payload).toMatchObject({ text: 'chosen words', headingPath: ['Guide', 'Setup'] });
    expect(card.current?.status).toBe('waiting');
    runs[0]!.h.onText('picked');
    expect(card.current).toMatchObject({ status: 'streaming', text: 'picked' });
    runs[0]!.h.onDone('picked phrase');
    expect(card.current).toMatchObject({ status: 'done', text: 'picked phrase' });
    // Nothing is applied until Accept.
    expect(ed.getText()).toBe('# Guide\n\n## Setup\n\nFirst chosen words here.');
  });

  it('without a selection works on the paragraph at the caret', async () => {
    await setup('One.\n\nSecond paragraph here.\n\nThree.');
    ed.view.dispatch({ selection: { anchor: 10 } });
    await runAction(IMPROVE);
    expect(runs[0]!.payload.text).toBe('Second paragraph here.');
  });

  it('accepting is one transaction and one undo step', async () => {
    await setup('Keep this. Change teh words. Keep that.');
    select(11, 28);
    await runAction(IMPROVE);
    runs[0]!.h.onDone('Change the words.');
    const before = ed.view.state.doc;
    expect(acceptCard()).toBe(true);
    expect(ed.getText()).toBe('Keep this. Change the words. Keep that.');
    expect(card.current).toBeNull();
    expect(undo(ed.view)).toBe(true);
    expect(ed.view.state.doc.eq(before)).toBe(true);
    expect(ed.getText()).toBe('Keep this. Change teh words. Keep that.');
    // And one step was all it took.
    expect(undo(ed.view)).toBe(false);
  });

  it('Accept is refused when the text under the card changed, and says so', async () => {
    await setup('Alpha beta gamma.');
    select(0, 17);
    await runAction(IMPROVE);
    runs[0]!.h.onDone('ALPHA');
    ed.view.dispatch({ changes: { from: 6, to: 10, insert: 'BETA' }, userEvent: 'input.type' });
    expect(acceptCard()).toBe(false);
    expect(card.current?.status).toBe('stale');
    expect(ed.getText()).toBe('Alpha BETA gamma.');
  });

  it('follows the text through edits above it, so Accept still lands', async () => {
    await setup('Intro line.\n\nTarget text here.');
    select(13, 30);
    await runAction(IMPROVE);
    runs[0]!.h.onDone('Better text.');
    ed.view.dispatch({ changes: { from: 0, insert: 'More words. ' }, userEvent: 'input.type' });
    expect(acceptCard()).toBe(true);
    expect(ed.getText()).toBe('More words. Intro line.\n\nBetter text.');
  });

  it('Retry asks again, using the text as it stands now, and the old run stops', async () => {
    await setup('Alpha beta gamma.');
    select(0, 17);
    await runAction(IMPROVE);
    runs[0]!.h.onDone('ALPHA');
    ed.view.dispatch({ changes: { from: 6, to: 10, insert: 'BETA' }, userEvent: 'input.type' });
    expect(acceptCard()).toBe(false);
    await retryCard();
    expect(runs).toHaveLength(2);
    expect(runs[0]!.cancel).toHaveBeenCalled();
    expect(runs[1]!.payload.text).toBe('Alpha BETA gamma.');
    expect(card.current).toMatchObject({ status: 'waiting', text: '' });
    runs[1]!.h.onDone('Alpha BETA gamma!');
    expect(acceptCard()).toBe(true);
    expect(ed.getText()).toBe('Alpha BETA gamma!');
  });

  it('a refusal in the middle of the stream discards the partial text', async () => {
    await setup('Some words.');
    select(0, 11);
    await runAction(IMPROVE);
    runs[0]!.h.onText('Some of the rewr');
    runs[0]!.h.onError({ kind: 'refused', message: '' });
    expect(card.current).toMatchObject({ status: 'error', text: '' });
    expect(card.current?.failure?.kind).toBe('refused');
    expect(acceptCard()).toBe(false);
    expect(ed.getText()).toBe('Some words.');
  });

  it('ignores what a superseded run still says', async () => {
    await setup('Some words.');
    select(0, 11);
    await runAction(IMPROVE);
    runs[0]!.h.onDone('first answer');
    await retryCard();
    runs[0]!.h.onText('late chunk of the first run');
    runs[0]!.h.onError({ kind: 'network', message: 'late' });
    expect(card.current).toMatchObject({ status: 'waiting', text: '' });
    runs[1]!.h.onDone('second answer');
    expect(card.current?.text).toBe('second answer');
  });

  it('Discard stops the request, leaves the document alone and gives the caret back', async () => {
    await setup('Some words here.');
    select(5, 10);
    await runAction(IMPROVE);
    ed.view.dispatch({ selection: { anchor: 0 } });
    discardCard();
    expect(runs[0]!.cancel).toHaveBeenCalled();
    expect(card.current).toBeNull();
    expect(ed.getText()).toBe('Some words here.');
    expect(ed.view.state.selection.main).toMatchObject({ from: 5, to: 10 });
  });

  it('Esc in the editor discards the card', async () => {
    await setup('Some words here.');
    select(5, 10);
    await runAction(IMPROVE);
    ed.view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(card.current).toBeNull();
    expect(runs[0]!.cancel).toHaveBeenCalled();
  });

  it('keeps one card per editor: a new action replaces the old card and cancels its request', async () => {
    await setup('One thing. Another thing.');
    select(0, 10);
    await runAction(IMPROVE);
    select(11, 24);
    await runAction({ ...IMPROVE, action: 'shorten' });
    expect(runs[0]!.cancel).toHaveBeenCalled();
    expect(card.current?.action).toBe('shorten');
  });

  it('switching tab cancels the request and takes the card away', async () => {
    await setup('Some words here.');
    stop = startAssist();
    select(0, 4);
    await runAction(IMPROVE);
    const first = documents.activeId;
    documents.newUntitled();
    flushSync();
    expect(runs[0]!.cancel).toHaveBeenCalled();
    expect(card.current).toBeNull();
    expect(documents.activeId).not.toBe(first);
  });

  it('a card for another document is not shown after the switch', async () => {
    await setup('Some words here.');
    select(0, 4);
    await runAction(IMPROVE);
    cancelForSwitch();
    expect(card.current).toBeNull();
  });
});

describe('continue and the document-wide actions', () => {
  it('continue inserts at the caret, as one undo step, with a space where one is needed', async () => {
    await setup('First paragraph.\n\nThe story begins');
    ed.view.dispatch({ selection: { anchor: ed.view.state.doc.length } });
    await runAction({ titleKey: 'assist.continue', action: 'continue', mode: 'insertAt' });
    expect(runs[0]!.payload.text).toBe('The story begins');
    expect(runs[0]!.payload.before).toBe('First paragraph.\n\nThe story begins');
    runs[0]!.h.onDone('with a door.');
    expect(acceptCard()).toBe(true);
    expect(ed.getText()).toBe('First paragraph.\n\nThe story begins with a door.');
    expect(undo(ed.view)).toBe(true);
    expect(ed.getText()).toBe('First paragraph.\n\nThe story begins');
  });

  it('summarise sends the selection, else the whole document, and inserts below', async () => {
    await setup('# Title\n\nBody text here.\n\nMore.');
    select(9, 24);
    await runAction(SUMMARISE);
    expect(runs[0]!.payload.text).toBe('Body text here.');
    runs[0]!.h.onDone('A summary.');
    expect(card.current?.mode).toBe('below');
    expect(acceptCard()).toBe(true);
    expect(ed.getText()).toBe('# Title\n\nBody text here.\n\nA summary.\n\nMore.');

    ed.view.dispatch({ selection: { anchor: 0 } });
    await runAction(SUMMARISE);
    expect(runs[1]!.payload.text).toBe(ed.getText());
  });

  it('beyond 24,000 characters it asks for a selection instead of sending anything', async () => {
    await setup('word '.repeat(DOC_CAP / 5 + 10));
    ed.view.dispatch({ selection: { anchor: 0 } });
    await runAction(SUMMARISE);
    expect(runs).toHaveLength(0);
    expect(card.current).toBeNull();
    expect(documents.bar?.message).toMatch(/too long/);
    // A selection within the cap goes ahead.
    select(0, 200);
    await runAction(SUMMARISE);
    expect(runs).toHaveLength(1);
  });
});

describe('before anything is sent', () => {
  it('with no Quality profile the setup card shows and nothing is asked', async () => {
    await setup('Some words.', { quality: null });
    select(0, 4);
    await runAction(IMPROVE);
    expect(runs).toHaveLength(0);
    expect(card.current).toBeNull();
    expect(documents.bar?.message).toBe('Set up an AI provider to use Assist.');
  });

  it('with a profile that has no key the setup card shows', async () => {
    await setup('Some words.', { profiles: [profile({ hasKey: false })] });
    select(0, 4);
    await runAction(IMPROVE);
    expect(runs).toHaveLength(0);
    expect(documents.bar?.message).toBe('Set up an AI provider to use Assist.');
  });

  it('the first request to an origin shows the host and the exact text; Cancel sends nothing', async () => {
    await setup('Alpha beta.\n\n## Part\n\nSecret words here.', { acknowledged: [] });
    select(ed.getText().indexOf('Secret'), ed.getText().length);
    await runAction(IMPROVE);
    expect(runs).toHaveLength(0);
    expect(card.current).toMatchObject({ status: 'preview', host: 'api.anthropic.com', preview: 'Section: Part\n\nSecret words here.' });
    discardCard();
    expect(runs).toHaveLength(0);
    expect(settings.ai.acknowledged).toEqual([]);
  });

  it('Send stores the acknowledgement per origin and then asks', async () => {
    await setup('Alpha beta.', { acknowledged: [] });
    select(0, 5);
    await runAction(IMPROVE);
    await sendCard();
    await settle();
    expect(settings.ai.acknowledged).toEqual(['https://api.anthropic.com']);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.payload.text).toBe('Alpha');
    // The next action to the same origin goes straight out.
    discardCard();
    await runAction(IMPROVE);
    expect(runs).toHaveLength(2);
    expect(card.current?.status).toBe('waiting');
  });

  it('with Never send on for the document, a calm bar shows and nothing is asked', async () => {
    await setup('Alpha beta.');
    await ignores.setNeverSend(documents.active.id, null, true);
    select(0, 5);
    await runAction(IMPROVE);
    expect(runs).toHaveLength(0);
    expect(card.current).toBeNull();
    expect(documents.bar?.message).toBe('This document is set to never send text to AI.');
    expect(documents.bar?.action?.command).toBe('assist.neverSend');
    ignores.forget(documents.active.id);
  });

  it('read-only editors cannot run actions', async () => {
    await setup('Alpha beta.');
    ui.locked = true;
    select(0, 5);
    await runAction(IMPROVE);
    expect(runs).toHaveLength(0);
    expect(card.current).toBeNull();
  });
});

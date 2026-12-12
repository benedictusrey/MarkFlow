import { clearMocks } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { card, discardCard, runAction, type CardModel } from '../ai/assist.svelte';
import { refreshProfiles } from '../ai/gate';
import { startRun } from '../ai/run';
import { setActiveEditor } from '../editor/active';
import { createEditor, type EditorHandle } from '../editor/createEditor';
import { mockBackend, settle } from '../shell/backstage/testSupport';
import { documents } from '../state/documents.svelte';
import { defaultSettings, loadSettings } from '../state/settings.svelte';
import { ui } from '../state/ui.svelte';
import AiResultCard from './AiResultCard.svelte';

vi.mock('../ai/run', async (orig) => ({ ...(await orig<typeof import('../ai/run')>()), startRun: vi.fn() }));

const model = (over: Partial<CardModel> = {}): CardModel => ({
  id: 1, docId: 'd1', titleKey: 'assist.improve', action: 'improve', mode: 'replace', status: 'done', original: 'The quick brown fox', payload: { text: 'The quick brown fox', headingPath: [], before: '', language: '', question: '' },
  profileId: 'w', origin: 'https://api.anthropic.com', host: 'api.anthropic.com', preview: 'The quick brown fox', text: 'The quick red fox', failure: null, ...over,
});

afterEach(() => {
  cleanup();
  card.current = null;
  clearMocks();
});

describe('the result card', () => {
  it('shows a deletion and an insertion with more than colour: struck through and underlined', async () => {
    card.current = model();
    const { container } = render(AiResultCard);
    await settle();
    const del = container.querySelector('del.del')!;
    const ins = container.querySelector('ins.add')!;
    expect(del.textContent!.trim()).toBe('brown');
    expect(ins.textContent!.trim()).toBe('red');
    expect(del.getAttribute('title')).toBe('Removed');
    expect(ins.getAttribute('title')).toBe('Added');
    expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy();
  });

  it('the document-wide results offer Insert below, Copy and Discard instead of Accept', async () => {
    card.current = model({ mode: 'below', original: '', text: 'A summary.' });
    render(AiResultCard);
    await settle();
    expect(screen.getByRole('button', { name: 'Insert below' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });

  it('the first-use preview shows the host and the exact text, with Send and Cancel', async () => {
    card.current = model({ status: 'preview', text: '', preview: 'Section: A\n\nExact words.' });
    const { container } = render(AiResultCard);
    await settle();
    expect(container.querySelector('pre')!.textContent).toBe('Section: A\n\nExact words.');
    expect(container.textContent).toContain('api.anthropic.com');
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });

  it('says what went wrong in plain words, from t()', async () => {
    const cases: Array<[CardModel['failure'], RegExp]> = [
      [{ kind: 'unauthorized', message: 'x' }, /Check the key in AI providers/],
      [{ kind: 'rateLimited', message: 'x', retryAfter: 12 }, /Try again in 12 seconds/],
      [{ kind: 'rateLimited', message: 'x' }, /Try again in a moment/],
      [{ kind: 'timeout', message: 'x' }, /30 seconds/],
      [{ kind: 'refused', message: 'x' }, /declined this request/],
      [{ kind: 'network', message: 'x' }, /Couldn't reach the provider/],
    ];
    for (const [failure, re] of cases) {
      card.current = model({ status: 'error', text: '', failure });
      const { container, unmount } = render(AiResultCard);
      await settle();
      expect(container.querySelector('.note.error')!.textContent).toMatch(re);
      unmount();
    }
  });

  it('a 401 offers a button that opens the AI providers page', async () => {
    card.current = model({ status: 'error', text: '', failure: { kind: 'unauthorized', message: 'x' } });
    render(AiResultCard);
    await settle();
    expect(screen.getByRole('button', { name: 'Open AI providers' })).toBeTruthy();
    cleanup();
    cleanup();
    card.current = model({ status: 'error', text: '', failure: { kind: 'setup', message: 'raw words' } });
    const { container } = render(AiResultCard);
    await settle();
    expect(screen.getByRole('button', { name: 'Open AI providers' })).toBeTruthy();
    expect(container.textContent).not.toContain('raw words');
    cleanup();
    card.current = model({ status: 'error', text: '', failure: { kind: 'timeout', message: 'x' } });
    render(AiResultCard);
    await settle();
    expect(screen.queryByRole('button', { name: 'Open AI providers' })).toBeNull();
  });

  it('a stale card says the text changed and offers Retry, not Accept', async () => {
    card.current = model({ status: 'stale' });
    const { container } = render(AiResultCard);
    await settle();
    expect(container.textContent).toContain('The text changed while this was being written');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });

  it('announces the stage, never the tokens', async () => {
    card.current = model({ status: 'streaming', text: 'The' });
    const { container } = render(AiResultCard);
    await settle();
    const live = container.querySelector('[aria-live="polite"]')!;
    expect(live.textContent).toBe('Writing…');
    card.current!.text = 'The quick red';
    await settle();
    expect(live.textContent).toBe('Writing…');
    card.current!.status = 'done';
    await settle();
    expect(live.textContent).toBe('Result ready.');
  });

  it('takes the focus when it first opens, but a re-mount does not take it back', async () => {
    card.current = model();
    const first = render(AiResultCard);
    await settle();
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'AI result' }));
    first.unmount();
    const other = document.createElement('button');
    document.body.append(other);
    other.focus();
    render(AiResultCard);
    await settle();
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it('Esc inside the card discards it', async () => {
    card.current = model();
    render(AiResultCard);
    await settle();
    await fireEvent.keyDown(screen.getByRole('group', { name: 'AI result' }), { key: 'Escape' });
    expect(card.current).toBeNull();
  });
});

describe('the card in the editor', () => {
  let host: HTMLElement;
  let ed: EditorHandle;
  beforeEach(async () => {
    const d = defaultSettings();
    mockBackend({ ai_profiles_list: () => [{ id: 'w', name: 'W', preset: 'x', wire: 'anthropicMessages', baseUrl: 'https://api.anthropic.com/v1', model: 'm', auth: { kind: 'default' }, keyRef: 'k', extraHeaders: {}, extraBody: null, fallbacks: true, hasKey: true }] }, { ai: { ...d.ai, qualityProfile: 'w', acknowledged: ['https://api.anthropic.com'] } });
    await loadSettings();
    await refreshProfiles();
    documents.reset();
    ui.mode = 'markdown';
    host = document.createElement('div');
    document.body.append(host);
    ed = createEditor(host, 'Alpha beta.\n\nGamma delta.', { docId: documents.active.id });
    setActiveEditor(ed);
    vi.mocked(startRun).mockImplementation(() => ({ active: true, cancel: vi.fn() }));
  });
  afterEach(() => {
    discardCard(false);
    setActiveEditor(null);
    ed.destroy();
    host.remove();
  });

  it('Enter on the card itself does not accept; only the Accept button does', async () => {
    let h: import('../ai/run').RunHandlers | undefined;
    vi.mocked(startRun).mockImplementation((_p, _a, _pl, handlers) => {
      h = handlers;
      return { active: true, cancel: vi.fn() };
    });
    ed.view.dispatch({ selection: { anchor: 0, head: 11 } });
    await runAction({ titleKey: 'assist.improve', action: 'improve', mode: 'replace' });
    h!.onDone('Alpha gamma.');
    for (let i = 0; i < 20 && !host.querySelector('[aria-label="AI result"]'); i++) await new Promise((r) => setTimeout(r, 10));
    const el = host.querySelector<HTMLElement>('[aria-label="AI result"]')!;
    await settle();
    await fireEvent.keyDown(el, { key: 'Enter' });
    expect(ed.getText()).toBe('Alpha beta.\n\nGamma delta.');
    expect(card.current?.status).toBe('done');
    await fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(ed.getText()).toBe('Alpha gamma.\n\nGamma delta.');
  });

  it('opens under the last line of the text, without changing the document, and takes the focus', async () => {
    ed.view.dispatch({ selection: { anchor: 0, head: 11 } });
    await runAction({ titleKey: 'assist.improve', action: 'improve', mode: 'replace' });
    for (let i = 0; i < 20 && !host.querySelector('[aria-label="AI result"]'); i++) await new Promise((r) => setTimeout(r, 10));
    const el = host.querySelector<HTMLElement>('[aria-label="AI result"]');
    expect(el).not.toBeNull();
    expect(ed.getText()).toBe('Alpha beta.\n\nGamma delta.');
    // A block widget between the first paragraph and the second.
    const block = el!.closest('.mf-ai-card')!;
    expect(block.previousElementSibling?.textContent).toContain('Alpha beta.');
    expect(document.activeElement).toBe(el);
    // The card is gone from the page once discarded, and the editor has the keys back.
    discardCard();
    await settle();
    expect(host.querySelector('[aria-label="AI result"]')).toBeNull();
    expect(document.activeElement).toBe(ed.view.contentDOM);
  });
});

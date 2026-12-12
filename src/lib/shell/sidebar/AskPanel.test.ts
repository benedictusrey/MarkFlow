import { clearMocks } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ask, clearAsk } from '../../ai/ask.svelte';
import { refreshProfiles } from '../../ai/gate';
import { startRun, type RunHandlers } from '../../ai/run';
import { setActiveEditor } from '../../editor/active';
import { createEditor, type EditorHandle } from '../../editor/createEditor';
import { documents } from '../../state/documents.svelte';
import { defaultSettings, loadSettings } from '../../state/settings.svelte';
import { ignores } from '../../suggest/engine.svelte';
import { mockBackend, settle } from '../backstage/testSupport';
import AskPanel from './AskPanel.svelte';

vi.mock('../../ai/run', async (orig) => ({ ...(await orig<typeof import('../../ai/run')>()), startRun: vi.fn() }));

const DOC = '# Guide\n\nIntro text.\n\n## Setup\n\nInstall it.\n\n## Using the editor\n\nType things.';
let handlers: RunHandlers[];
let cancels: Array<ReturnType<typeof vi.fn>>;
let payloads: Array<import('../../ai/run').AiPayload>;
let host: HTMLElement;
let ed: EditorHandle;

const profile = { id: 'w', name: 'W', preset: 'x', wire: 'anthropicMessages', baseUrl: 'https://api.anthropic.com/v1', model: 'm', auth: { kind: 'default' }, keyRef: 'k', extraHeaders: {}, extraBody: null, fallbacks: true, hasKey: true };

async function setup(opts: { acknowledged?: string[]; quality?: string | null; doc?: string } = {}) {
  const d = defaultSettings();
  mockBackend({ ai_profiles_list: () => [profile] }, { ai: { ...d.ai, qualityProfile: opts.quality === undefined ? 'w' : opts.quality, acknowledged: opts.acknowledged ?? ['https://api.anthropic.com'] } });
  await loadSettings();
  await refreshProfiles();
  documents.reset();
  documents.setText(documents.active.id, opts.doc ?? DOC);
  host = document.createElement('div');
  document.body.append(host);
  ed = createEditor(host, opts.doc ?? DOC, { docId: documents.active.id });
  setActiveEditor(ed);
  documents.bar = null;
  handlers = [];
  cancels = [];
  payloads = [];
  vi.mocked(startRun).mockImplementation((_p, _a, payload, h) => {
    handlers.push(h);
    payloads.push(payload);
    const cancel = vi.fn();
    cancels.push(cancel);
    return { active: true, cancel } as never;
  });
}
afterEach(() => {
  cleanup();
  clearAsk();
  setActiveEditor(null);
  ed?.destroy();
  host?.remove();
  clearMocks();
  vi.mocked(startRun).mockReset();
});

const askIt = async (q: string) => {
  await fireEvent.input(screen.getByLabelText('Question'), { target: { value: q } });
  await fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
  await settle();
};

describe('the Ask panel', () => {
  it('sends the question with the document, and holds one answer at a time', async () => {
    await setup();
    render(AskPanel);
    await askIt('How do I install it?');
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({ text: DOC, question: 'How do I install it?' });
    handlers[0]!.onText('See ');
    handlers[0]!.onDone('See [Setup](#setup) and "Using the editor".');
    await settle();
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Setup', '"Using the editor"']);
    // A second question replaces the answer and stops the first request.
    await askIt('And then?');
    expect(payloads).toHaveLength(2);
    expect(ask.answer).toBe('');
    expect(cancels[0]).toHaveBeenCalled();
  });

  it('a citation jumps to its heading in the editor', async () => {
    await setup();
    render(AskPanel);
    await askIt('Where?');
    handlers[0]!.onDone('Go to [Using the editor](#using-the-editor).');
    await settle();
    await fireEvent.click(screen.getByRole('link', { name: 'Using the editor' }));
    expect(ed.view.state.selection.main.head).toBe(DOC.indexOf('## Using the editor'));
  });

  it('never turns the answer into markup, whatever it holds', async () => {
    await setup();
    const { container } = render(AskPanel);
    await askIt('Hi');
    handlers[0]!.onDone('<img src=x onerror="window.pwned=1"><script>window.pwned=2</script> [click](javascript:alert(1)) **bold**');
    await settle();
    expect(container.querySelector('img, script')).toBeNull();
    expect(container.querySelectorAll('a[href]')).toHaveLength(0);
    expect(container.querySelector('.answer')!.textContent).toContain('<img src=x onerror="window.pwned=1"><script>window.pwned=2</script> click bold');
    expect((window as unknown as { pwned?: number }).pwned).toBeUndefined();
  });

  it('a refusal mid-answer shows the calm message and no partial answer', async () => {
    await setup();
    const { container } = render(AskPanel);
    await askIt('Hi');
    handlers[0]!.onText('Part of an ans');
    handlers[0]!.onError({ kind: 'refused', message: '' });
    await settle();
    expect(ask.answer).toBe('');
    expect(container.textContent).toContain('declined this request');
    expect(container.textContent).not.toContain('Part of an ans');
  });

  it('a setup or address problem offers the AI providers button, with no backend words', async () => {
    await setup();
    const { container } = render(AskPanel);
    for (const kind of ['setup', 'changed'] as const) {
      await askIt('Hi ' + kind);
      handlers.at(-1)!.onError({ kind, message: 'raw backend words' });
      await settle();
      expect(screen.getByRole('button', { name: 'Open AI providers' }), kind).toBeTruthy();
      expect(container.textContent).not.toContain('raw backend words');
    }
  });

  it('shows the first-use preview with the exact text, and sends nothing on Cancel', async () => {
    await setup({ acknowledged: [] });
    const { container } = render(AskPanel);
    await askIt('Why?');
    expect(handlers).toHaveLength(0);
    expect(container.querySelector('pre')!.textContent).toBe(`Why?\n\n${DOC}`);
    expect(container.textContent).toContain('api.anthropic.com');
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(handlers).toHaveLength(0);
    await askIt('Why?');
    await fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await settle();
    expect(handlers).toHaveLength(1);
  });

  it('asks about the selection instead when there is one, and says to select when the document is too long', async () => {
    await setup({ doc: 'word '.repeat(6000) });
    render(AskPanel);
    await askIt('Summary?');
    expect(handlers).toHaveLength(0);
    expect(screen.getByRole('status').textContent).toMatch(/too long/);
    ed.view.dispatch({ selection: { anchor: 0, head: 100 } });
    await askIt('Summary?');
    expect(handlers).toHaveLength(1);
    expect(payloads[0]!.text).toHaveLength(100);
  });

  it('with no profile the setup card shows; with never-send on a calm note does', async () => {
    await setup({ quality: null });
    render(AskPanel);
    await askIt('Hi');
    expect(handlers).toHaveLength(0);
    expect(documents.bar?.message).toBe('Set up an AI provider to use Assist.');
    cleanup();
    clearAsk();

    await setup();
    await ignores.setNeverSend(documents.active.id, null, true);
    render(AskPanel);
    await askIt('Hi');
    expect(handlers).toHaveLength(0);
    expect(screen.getByRole('status').textContent).toMatch(/never send/i);
    ignores.forget(documents.active.id);
  });

  it('does not ask an empty question', async () => {
    await setup();
    render(AskPanel);
    await askIt('   ');
    expect(handlers).toHaveLength(0);
  });
});

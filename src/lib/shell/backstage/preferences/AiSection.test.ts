import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import presetsJson from '../../../../../src-tauri/src/ai/presets.json';
import type { ProfileView } from '../../../ai/api';
import { settings } from '../../../state/settings.svelte';
import { noteSettingsFile, validateSettingsWrite } from '../../../state/settingsFile';
import { mockBackend, settle, type Calls } from '../testSupport';
import AiSection from './AiSection.svelte';

const KEY = 'sk-test-NOT-A-REAL-KEY-123456';

afterEach(() => {
  cleanup();
  clearMocks();
});

let store: ProfileView[];
let counter: number;

/** The backend as the page sees it: profiles echo back with `hasKey`, and the key itself is never returned. */
function backend(extra: Record<string, (args: Record<string, unknown>) => unknown> = {}, initial: ProfileView[] = []): Calls {
  store = initial;
  counter = 0;
  return mockBackend({
    ai_presets: () => presetsJson,
    ai_profiles_list: () => store,
    ai_profile_save: (a) => {
      const p = a.profile as ProfileView;
      const key = a.key as string | null;
      const prev = store.find((s) => s.id === p.id);
      const view: ProfileView = { ...p, id: p.id || `p${++counter}`, keyRef: 'profile-x', hasKey: Boolean(key) || Boolean(prev?.hasKey) };
      store = prev ? store.map((s) => (s.id === view.id ? view : s)) : [...store, view];
      return view;
    },
    ai_profile_delete: (a) => void (store = store.filter((s) => s.id !== a.profileId)),
    ai_key_clear: (a) => {
      store = store.map((s) => (s.id === a.profileId ? { ...s, hasKey: false } : s));
      return store.find((s) => s.id === a.profileId);
    },
    ...extra,
  });
}

const profile = (over: Partial<ProfileView> = {}): ProfileView => ({
  id: 'a1',
  name: 'Work',
  preset: 'anthropic',
  wire: 'anthropicMessages',
  baseUrl: 'https://api.anthropic.com/v1',
  model: 'claude-opus-5-5',
  auth: { kind: 'default' },
  keyRef: 'profile-a1',
  extraHeaders: {},
  extraBody: null,
  fallbacks: true,
  hasKey: true,
  ...over,
});

async function add(presetName: string) {
  await fireEvent.change(screen.getByLabelText('Start from'), { target: { value: presetsJson.find((p) => p.name === presetName)!.id } });
  await fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await settle();
}

beforeEach(() => {
  settings.ai = { quickProfile: null, qualityProfile: null, profiles: [], acknowledged: [] };
});

describe('AI providers page', () => {
  it('offers the presets: Anthropic, OpenAI, Gemini, OpenRouter, Ollama, LM Studio and Custom', async () => {
    backend();
    render(AiSection);
    await settle();
    const names = within(screen.getByLabelText('Start from')).getAllByRole('option').map((o) => o.textContent);
    expect(names).toEqual(['Anthropic (Claude)', 'OpenAI', 'Google Gemini', 'OpenRouter', 'Ollama (local)', 'LM Studio (local)', 'Custom']);
    expect(screen.getByText('No providers yet. Add one below.')).toBeTruthy();
  });

  it('adds an Ollama profile with its local address, no key, and saves without one', async () => {
    const calls = backend();
    render(AiSection);
    await settle();
    await add('Ollama (local)');
    expect((screen.getByLabelText('Base URL') as HTMLInputElement).value).toBe('http://localhost:11434/v1');
    expect((screen.getByLabelText('Base URL') as HTMLInputElement).readOnly).toBe(false);
    expect(screen.queryByLabelText('API key')).toBeNull();
    expect(screen.getByText('No key needed')).toBeTruthy();
    await fireEvent.input(screen.getByLabelText('Model'), { target: { value: 'llama3.2' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save provider' }));
    await settle();
    const { profile: sent, key } = (calls.of('ai_profile_save') as Array<{ profile: ProfileView; key: string | null }>)[0]!;
    expect(sent).toMatchObject({ name: 'Ollama (local)', preset: 'ollama', wire: 'openAiChat', model: 'llama3.2', auth: { kind: 'none' } });
    expect(key).toBeNull();
    expect(screen.getByText('Saved.')).toBeTruthy();
  });

  it('sends the key once and afterwards shows only "Key saved"', async () => {
    const calls = backend();
    render(AiSection);
    await settle();
    await add('Anthropic (Claude)');
    const input = screen.getByLabelText('API key') as HTMLInputElement;
    expect(input.type).toBe('password');
    await fireEvent.input(input, { target: { value: KEY } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save provider' }));
    await settle();
    expect((calls.of('ai_profile_save') as Array<{ key: string }>)[0]!.key).toBe(KEY);
    expect(screen.queryByLabelText('API key')).toBeNull();
    expect(screen.getAllByText('Key saved').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Replace' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove key' })).toBeTruthy();
    // Not in the page, not in what the page holds, not in what the backend returned.
    expect(document.body.innerHTML).not.toContain(KEY);
    expect(JSON.stringify(settings)).not.toContain(KEY);
    expect(JSON.stringify(store)).not.toContain(KEY);
    expect([...document.querySelectorAll('input, textarea')].some((el) => (el as HTMLInputElement).value === KEY)).toBe(false);
  });

  it('Replace asks for a new key and Remove key clears the saved one', async () => {
    const calls = backend({}, [profile()]);
    render(AiSection);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Edit Work' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(screen.getByLabelText('API key')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Remove key' }));
    expect(screen.getByText('Remove the saved key for Work? You will need to paste it again.')).toBeTruthy();
    expect(calls.of('ai_key_clear')).toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(calls.of('ai_key_clear')).toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: 'Remove key' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await settle();
    expect(calls.of('ai_key_clear')).toEqual([{ profileId: 'a1' }]);
    expect(screen.getByLabelText('API key')).toBeTruthy();
  });

  it('warns that changing the address of a custom provider removes its saved key, and asks for it again', async () => {
    backend({}, [profile({ id: 'c1', name: 'Gw', preset: 'custom', wire: 'openAiChat', baseUrl: 'https://gateway.example.com/v1', model: 'm', fallbacks: false })]);
    render(AiSection);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Edit Gw' }));
    expect(screen.queryByLabelText('API key')).toBeNull();
    await fireEvent.input(screen.getByLabelText('Base URL'), { target: { value: 'https://gateway.example.com/v1/other' } });
    expect(screen.queryByLabelText('API key')).toBeNull();
    await fireEvent.input(screen.getByLabelText('Base URL'), { target: { value: 'https://other.example.com/v1' } });
    expect(screen.getByText(/removes the saved key/)).toBeTruthy();
    expect(screen.getByLabelText('API key')).toBeTruthy();
  });

  it('the first saved profile takes both jobs; the choices write to settings', async () => {
    const calls = backend();
    render(AiSection);
    await settle();
    await add('OpenAI');
    await fireEvent.input(screen.getByLabelText('API key'), { target: { value: KEY } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save provider' }));
    await settle();
    const patches = calls.of('settings_set') as Array<{ patch: unknown }>;
    expect(patches.at(-1)!.patch).toEqual({ ai: { quickProfile: 'p1', qualityProfile: 'p1' } });
  });

  it('Test connection shows latency, the model count and the reply', async () => {
    backend({ ai_test: () => ({ latencyMs: 812, reply: 'ok', model: 'claude-opus-5-5', modelCount: 7, models: [{ id: 'claude-opus-5-5', name: 'Claude Opus 5.5' }], modelsError: null }) }, [profile()]);
    render(AiSection);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Edit Work' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await settle();
    expect(screen.getByText('Connected in 812 ms. 7 models available.')).toBeTruthy();
    expect(screen.getByText('The model replied: ok')).toBeTruthy();
    expect(document.querySelectorAll('datalist option').length).toBe(1);
  });

  it('Test connection says what went wrong in plain words', async () => {
    backend({ ai_test: () => Promise.reject({ kind: 'Unauthorized', message: 'The provider did not accept the key. Check it under Preferences, AI providers.' }) }, [profile()]);
    render(AiSection);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Edit Work' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await settle();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('The test failed.');
    expect(alert.textContent).toContain('did not accept the key');
  });

  it('shows a busy state while testing and needs a saved profile first', async () => {
    let release: (v: unknown) => void = () => {};
    backend({ ai_test: () => new Promise((r) => (release = r)) }, [profile()]);
    render(AiSection);
    await settle();
    await add('Ollama (local)');
    expect((screen.getByRole('button', { name: 'Test connection' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Fetch models' }) as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.click(screen.getByRole('button', { name: 'Edit Work' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await settle();
    expect((screen.getByRole('button', { name: 'Testing…' }) as HTMLButtonElement).disabled).toBe(true);
    release({ latencyMs: 5, reply: '', model: 'm', modelCount: 0, models: [], modelsError: null });
    await settle();
    expect(screen.getByRole('button', { name: 'Test connection' })).toBeTruthy();
    expect(screen.getByText('The model sent an empty reply.')).toBeTruthy();
  });

  it('Fetch models fills the model list', async () => {
    backend({ ai_models: () => [{ id: 'gpt-a', name: 'gpt-a' }, { id: 'gpt-b', name: 'gpt-b' }] }, [profile({ id: 'o1', name: 'Ollama', preset: 'ollama', wire: 'openAiChat', baseUrl: 'http://localhost:11434/v1', auth: { kind: 'none' }, hasKey: false, model: '' })]);
    render(AiSection);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Edit Ollama' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Fetch models' }));
    await settle();
    expect([...document.querySelectorAll('datalist option')].map((o) => (o as HTMLOptionElement).value)).toEqual(['gpt-a', 'gpt-b']);
    expect(screen.getByText('2 models found.')).toBeTruthy();
  });

  it('shows the fallbacks toggle only for Anthropic models that accept it', async () => {
    backend({}, [profile()]);
    render(AiSection);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Edit Work' }));
    const toggle = () => screen.queryByRole('checkbox', { name: /Retry declined requests/ });
    expect((toggle() as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/Anthropic can run it again on a fallback model/)).toBeTruthy();
    for (const [model, shown] of [['claude-haiku-5-5', false], ['claude-sonnet-5-5', true], ['claude-fable-5-2', true], ['claude-opus-4-8', false], ['claude-opus-5-5', true]] as const) {
      await fireEvent.input(screen.getByLabelText('Model'), { target: { value: model } });
      expect(toggle() !== null, model).toBe(shown);
    }
    cleanup();
    backend({}, [profile({ id: 'o', preset: 'openai', wire: 'openAiChat', model: 'gpt-5' })]);
    render(AiSection);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Edit Work' }));
    expect(toggle()).toBeNull();
  });

  it('turning the fallbacks toggle off is saved with the profile', async () => {
    const calls = backend({}, [profile()]);
    render(AiSection);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Edit Work' }));
    await fireEvent.click(screen.getByRole('checkbox', { name: /Retry declined requests/ }));
    await fireEvent.click(screen.getByRole('button', { name: 'Save provider' }));
    await settle();
    expect((calls.of('ai_profile_save') as Array<{ profile: ProfileView; key: null }>)[0]!.profile.fallbacks).toBe(false);
  });

  it('Custom takes extra headers and body as JSON and refuses what would replace the key or the core fields', async () => {
    const calls = backend();
    render(AiSection);
    await settle();
    await add('Custom');
    await fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'Gateway' } });
    await fireEvent.input(screen.getByLabelText('Base URL'), { target: { value: 'https://gateway.example.com/v1' } });
    const headers = screen.getByLabelText('Extra headers (JSON)');
    await fireEvent.input(headers, { target: { value: '{"Authorization": "Bearer x"}' } });
    expect(screen.getByText('The header Authorization carries the key and cannot be set here.')).toBeTruthy();
    await fireEvent.input(headers, { target: { value: '{oops' } });
    expect(screen.getByText(/That is not valid JSON/)).toBeTruthy();
    await fireEvent.input(headers, { target: { value: '{"X-Team": "docs"}' } });
    const body = screen.getByLabelText('Extra request body (JSON)');
    await fireEvent.input(body, { target: { value: '{"model": "x"}' } });
    expect(screen.getByText('The request body field model is set by MarkFlow and cannot be changed here.')).toBeTruthy();
    await fireEvent.input(headers, { target: { value: '{"X-Api-Token": "abc"}' } });
    expect(screen.getByText('The header X-Api-Token looks like it carries a credential. Put the key in the key field instead.')).toBeTruthy();
    expect(screen.getByText(/belongs in the key field/)).toBeTruthy();
    await fireEvent.input(headers, { target: { value: '{"X-Team": "docs"}' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save provider' }));
    await settle();
    expect(calls.of('ai_profile_save')).toEqual([]);
    expect(screen.getByRole('alert').textContent).toContain('cannot be changed here');
    await fireEvent.input(body, { target: { value: '{"top_k": 3}' } });
    await fireEvent.input(screen.getByLabelText('Model'), { target: { value: 'm' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save provider' }));
    await settle();
    const { profile: sent } = (calls.of('ai_profile_save') as Array<{ profile: ProfileView }>)[0]!;
    expect(sent).toMatchObject({ preset: 'custom', extraHeaders: { 'X-Team': 'docs' }, extraBody: { top_k: 3 } });
  });

  it('a preset address is shown but not editable; Custom needs a name and an address', async () => {
    backend();
    render(AiSection);
    await settle();
    await add('OpenAI');
    expect((screen.getByLabelText('Base URL') as HTMLInputElement).readOnly).toBe(true);
    cleanup();
    backend();
    render(AiSection);
    await settle();
    await add('Custom');
    await fireEvent.click(screen.getByRole('button', { name: 'Save provider' }));
    expect(screen.getByRole('alert').textContent).toBe('Give the provider a name.');
  });

  it('shows a backend refusal in plain words and keeps the form', async () => {
    backend({ ai_profile_save: () => Promise.reject({ kind: 'Invalid', message: 'A plain http address is allowed only for this computer (localhost).' }) });
    render(AiSection);
    await settle();
    await add('Ollama (local)');
    await fireEvent.input(screen.getByLabelText('Base URL'), { target: { value: 'http://example.com/v1' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save provider' }));
    await settle();
    expect(screen.getByRole('alert').textContent).toContain("Couldn't save. A plain http address");
    expect((screen.getByLabelText('Base URL') as HTMLInputElement).value).toBe('http://example.com/v1');
  });

  it('deleting asks first, inline, and then removes the profile', async () => {
    const calls = backend({}, [profile()]);
    render(AiSection);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Delete Work' }));
    expect(screen.getByText('Delete Work? Its saved key is removed too.')).toBeTruthy();
    expect(calls.of('ai_profile_delete')).toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.queryByText(/Its saved key is removed too/)).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Delete Work' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await settle();
    expect(calls.of('ai_profile_delete')).toEqual([{ profileId: 'a1' }]);
    expect(screen.getByText('No providers yet. Add one below.')).toBeTruthy();
  });

  it('assigns a profile to Quick and to Quality', async () => {
    const calls = backend({}, [profile(), profile({ id: 'b2', name: 'Local' })]);
    render(AiSection);
    await settle();
    await fireEvent.change(screen.getByLabelText('Quick: ghost text and completions'), { target: { value: 'b2' } });
    await fireEvent.change(screen.getByLabelText('Quality: rewrite, summarise and ask'), { target: { value: 'a1' } });
    await settle();
    const patches = (calls.of('settings_set') as Array<{ patch: unknown }>).map((c) => c.patch);
    expect(patches).toEqual([{ ai: { quickProfile: 'b2' } }, { ai: { qualityProfile: 'a1' } }]);
    await fireEvent.change(screen.getByLabelText('Quick: ghost text and completions'), { target: { value: '' } });
    await settle();
    expect((calls.of('settings_set') as Array<{ patch: unknown }>).at(-1)!.patch).toEqual({ ai: { quickProfile: null } });
  });

  it('says so when the saved providers cannot be read', async () => {
    backend({ ai_profiles_list: () => Promise.reject('boom') });
    render(AiSection);
    await settle();
    expect(screen.getByRole('alert').textContent).toBe("Couldn't read the saved providers. boom");
  });
});

describe('settings.json validation of the ai section', () => {
  const file = 'C:\\Users\\x\\settings.json';
  beforeEach(() => noteSettingsFile(file));
  const check = (ai: unknown) => validateSettingsWrite(file, JSON.stringify({ ai }));

  it('accepts profile ids, null and a list of profiles', () => {
    expect(check({ quickProfile: 'p1', qualityProfile: null, profiles: [] })).toBeNull();
    expect(check({})).toBeNull();
    expect(validateSettingsWrite(file, '{}')).toBeNull();
  });

  it('refuses an assignment that is not a profile id and profiles that are not a list', () => {
    expect(check({ quickProfile: 5 })).toBe('ai.quickProfile must be a profile id (letters, digits, - and _, up to 64) or null.');
    expect(check({ qualityProfile: 'has space' })).toContain('ai.qualityProfile');
    expect(check({ quickProfile: 'a'.repeat(65) })).toContain('ai.quickProfile');
    expect(check({ profiles: 'x' })).toContain('ai.profiles');
    const item = { id: 'p1', name: 'A', baseUrl: 'https://a.example.com/v1' };
    expect(check({ profiles: [item] })).toBeNull();
    for (const bad of [{ ...item, id: 'has space' }, { ...item, name: 5 }, { ...item, baseUrl: undefined }, { ...item, extraHeaders: [] }, null, 'x']) {
      expect(check({ profiles: [bad] }), JSON.stringify(bad)).toContain('needs an id');
    }
    expect(check('nope')).toContain('ai section');
  });
});

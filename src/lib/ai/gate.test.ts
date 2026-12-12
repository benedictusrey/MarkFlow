import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mockBackend } from '../shell/backstage/testSupport';
import { documents } from '../state/documents.svelte';
import { defaultSettings, loadSettings, settings } from '../state/settings.svelte';
import { ignores } from '../suggest/engine.svelte';
import type { ProfileView } from './api';
import { acknowledge, ghostReady, hostOf, isAcknowledged, originOf, profileFor, profilesFresh, refreshProfiles, revoke, setNeverSend, neverSendOn } from './gate';

const view = (over: Partial<ProfileView> = {}): ProfileView => ({
  id: 'q', name: 'Quick', preset: 'anthropic', wire: 'anthropicMessages', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-haiku-5-5',
  auth: { kind: 'default' }, keyRef: 'k', extraHeaders: {}, extraBody: null, fallbacks: true, hasKey: true, ...over,
});

let list: ProfileView[];
beforeEach(async () => {
  list = [view(), view({ id: 'w', name: 'Work' })];
  const d = defaultSettings();
  // The store the backend mock answers from: the settings commands echo it back, so it holds the setup too.
  mockBackend({ ai_profiles_list: () => list }, { ai: { ...d.ai, quickProfile: 'q', qualityProfile: 'w' }, suggestions: { ...d.suggestions, intensity: 'helpful' } });
  await loadSettings();
  await refreshProfiles();
});
afterEach(() => clearMocks());

describe('which profile does the work', () => {
  it('the Quality profile for actions and the Quick one for ghost text', () => {
    expect(profileFor('quality')?.id).toBe('w');
    expect(profileFor('quick')?.id).toBe('q');
  });

  it('none when it is not assigned, does not exist, or has no key', async () => {
    settings.ai.quickProfile = null;
    expect(profileFor('quick')).toBeNull();
    settings.ai.qualityProfile = 'gone';
    expect(profileFor('quality')).toBeNull();
    list = [view({ hasKey: false })];
    settings.ai.quickProfile = 'q';
    await refreshProfiles();
    expect(profileFor('quick')).toBeNull();
  });

  it('a local provider with no key at all is usable', async () => {
    list = [view({ auth: { kind: 'none' }, hasKey: false, baseUrl: 'http://localhost:11434/v1' })];
    await refreshProfiles();
    expect(profileFor('quick')?.id).toBe('q');
    expect(originOf(profileFor('quick')!)).toBe('http://localhost:11434');
  });
});

describe('origins the user has agreed to send text to', () => {
  it('names the origin and the host of a profile', () => {
    expect(originOf(view())).toBe('https://api.anthropic.com');
    expect(hostOf('https://api.anthropic.com')).toBe('api.anthropic.com');
    expect(hostOf('http://localhost:11434')).toBe('localhost:11434');
  });

  it('stores an acknowledgement in the settings, once, and can revoke it', async () => {
    expect(isAcknowledged('https://api.anthropic.com')).toBe(false);
    await acknowledge('https://api.anthropic.com');
    await acknowledge('https://api.anthropic.com');
    expect(settings.ai.acknowledged).toEqual(['https://api.anthropic.com']);
    expect(isAcknowledged('https://api.anthropic.com')).toBe(true);
    await revoke('https://api.anthropic.com');
    expect(settings.ai.acknowledged).toEqual([]);
  });
});

describe('never send, for the document on screen', () => {
  it('toggles in the sidecar store and reads back', async () => {
    const id = documents.active.id;
    expect(neverSendOn()).toBe(false);
    await setNeverSend(true);
    expect(neverSendOn()).toBe(true);
    expect(ignores.neverSend(id)).toBe(true);
    await setNeverSend(false);
    expect(neverSendOn()).toBe(false);
  });
});

describe('ghost text needs every condition', () => {
  beforeEach(async () => {
    await acknowledge('https://api.anthropic.com');
    await setNeverSend(false);
  });

  it('is ready with Helpful, AI on, a Quick profile with a key, an acknowledged origin and no never-send', () => {
    expect(ghostReady(documents.active.id)).toEqual({ profileId: 'q', origin: 'https://api.anthropic.com' });
  });

  it('never in Quiet or Off', () => {
    settings.suggestions.intensity = 'quiet';
    expect(ghostReady(documents.active.id)).toBeNull();
    settings.suggestions.intensity = 'off';
    expect(ghostReady(documents.active.id)).toBeNull();
  });

  it('never with the AI kind turned off, no profile, an unacknowledged origin or never-send on', async () => {
    settings.suggestions.kinds.ai = false;
    expect(ghostReady(documents.active.id)).toBeNull();
    settings.suggestions.kinds.ai = true;
    settings.ai.quickProfile = null;
    expect(ghostReady(documents.active.id)).toBeNull();
    settings.ai.quickProfile = 'q';
    await revoke('https://api.anthropic.com');
    expect(ghostReady(documents.active.id)).toBeNull();
    await acknowledge('https://api.anthropic.com');
    await setNeverSend(true);
    expect(ghostReady(documents.active.id)).toBeNull();
  });
});

describe('the origin is never older than the profile', () => {
  it('after the base URL was edited, ghost text is silent until the new origin is agreed to', async () => {
    await acknowledge('https://api.anthropic.com');
    await setNeverSend(false);
    expect(ghostReady(documents.active.id)).not.toBeNull();
    list = [view({ baseUrl: 'https://proxy.example.net/v1' }), view({ id: 'w', name: 'Work' })];
    // The ghost timer asks for fresh profiles first, whatever the age of the last read.
    await profilesFresh();
    expect(ghostReady(documents.active.id)).toBeNull();
    await acknowledge('https://proxy.example.net');
    expect(ghostReady(documents.active.id)).toEqual({ profileId: 'q', origin: 'https://proxy.example.net' });
  });
});

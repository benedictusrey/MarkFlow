import { clearMocks } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { neverSendOn } from '../../ai/gate';
import { ignores, setDocPathProvider } from '../../suggest/engine.svelte';
import { documents } from '../../state/documents.svelte';
import { defaultSettings, loadSettings, settings } from '../../state/settings.svelte';
import { mockBackend, settle } from '../backstage/testSupport';
import PrivacyDialog from './PrivacyDialog.svelte';

beforeEach(async () => {
  const d = defaultSettings();
  mockBackend({}, { ai: { ...d.ai, acknowledged: ['https://api.anthropic.com', 'http://localhost:11434'] } });
  await loadSettings();
  documents.reset();
});
afterEach(() => {
  setDocPathProvider(() => null);
  ignores.forget(documents.active.id);
  cleanup();
  clearMocks();
});

describe('the privacy dialog', () => {
  it('lists the origins you agreed to and revokes one', async () => {
    render(PrivacyDialog, { onclose: () => {} });
    await settle();
    expect(screen.getByText('api.anthropic.com')).toBeTruthy();
    expect(screen.getByText('localhost:11434')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Revoke api.anthropic.com' }));
    await settle();
    expect(settings.ai.acknowledged).toEqual(['http://localhost:11434']);
    expect(screen.queryByText('api.anthropic.com')).toBeNull();
  });

  it('says so when there is none', async () => {
    mockBackend();
    await loadSettings();
    render(PrivacyDialog, { onclose: () => {} });
    await settle();
    expect(screen.getByText(/None yet/)).toBeTruthy();
  });

  it('holds the Never send switch for the document on screen', async () => {
    render(PrivacyDialog, { onclose: () => {} });
    await settle();
    const box = screen.getByRole('checkbox', { name: 'Never send to AI' }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await fireEvent.click(box);
    await settle();
    expect(neverSendOn()).toBe(true);
    await fireEvent.click(box);
    await settle();
    expect(neverSendOn()).toBe(false);
  });

  it('says so when the AI setting of the document cannot be read, and does not show it as off', async () => {
    mockBackend({ suggest_ignores_get: () => { throw new Error('corrupt'); } });
    await loadSettings();
    setDocPathProvider(() => 'C:/docs/bad.md');
    await ignores.ensure(documents.active.id, 'C:/docs/bad.md');
    render(PrivacyDialog, { onclose: () => {} });
    await settle();
    expect(screen.getByText("Couldn't read this document's AI setting, so nothing is sent until it can be read.")).toBeTruthy();
    const box = screen.getByRole('checkbox', { name: 'Never send to AI' }) as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
    expect(box.checked).toBe(false);
  });
});

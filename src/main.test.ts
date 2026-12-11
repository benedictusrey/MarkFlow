import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, render } from '@testing-library/svelte';
import App from './App.svelte';

beforeEach(() => {
  mockIPC(() => [], { shouldMockEvents: true });
  // The IPC mock does not implement listener removal, which unmounting the app triggers.
  (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
});
const settle = () => new Promise((r) => setTimeout(r, 0));

afterEach(async () => {
  await settle(); // let the startup wiring finish so unmounting can detach its listeners
  cleanup();
  await settle();
  clearMocks();
});

describe('App shell', () => {
  it('renders a focused document area', () => {
    const { getByRole } = render(App);
    expect(document.activeElement).toBe(getByRole('textbox'));
  });

  it('shows one Untitled tab and titles the window after it', () => {
    const { getByRole } = render(App);
    expect(getByRole('tab', { name: 'Untitled' })).toBeTruthy();
    expect(document.title).toBe('Untitled — MarkFlow');
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, render } from '@testing-library/svelte';
import App from '../../App.svelte';
import { documents } from '../state/documents.svelte';

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  mockIPC(() => [], { shouldMockEvents: true });
  (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  documents.reset();
});
afterEach(async () => {
  await settle();
  cleanup();
  await settle();
  clearMocks();
});

describe('modal dialog', () => {
  it('ignores global shortcuts, and Esc still cancels after a backdrop click', async () => {
    const { container } = render(App);
    await settle();
    const id = documents.active.id;
    documents.setText(id, 'dirty');
    let result: boolean | undefined;
    void documents.close(id).then((r) => (result = r));
    await settle();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect((container.querySelector('.app') as HTMLElement & { inert?: boolean }).inert).toBe(true);

    // Mod-w while the dialog is open must not re-enter the prompt.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', ctrlKey: true, bubbles: true, cancelable: true }));
    await settle();
    expect(result).toBeUndefined();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    // A click on the scrim keeps focus inside the dialog, so Esc still works.
    const backdrop = document.querySelector('.backdrop')!;
    backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(document.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
    expect(result).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect((container.querySelector('.app') as HTMLElement & { inert?: boolean }).inert).toBeFalsy();
  });
});

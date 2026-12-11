import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
  observe() {}
  disconnect() {}
  unobserve() {}
};

const h = vi.hoisted(() => ({ restore: vi.fn() }));
vi.mock('../editor/scrollSync', async (orig) => ({
  ...(await orig<typeof import('../editor/scrollSync')>()),
  restorePreview: h.restore,
  editorTopLine: () => 42,
}));

import Workspace from './Workspace.svelte';
import { forgetRender } from '../reader/Preview.svelte';
import { setMode, ui } from '../state/ui.svelte';

const settle = async () => {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
    await tick();
  }
};

beforeEach(() => {
  forgetRender();
  h.restore.mockClear();
  ui.mode = 'markdown';
  ui.split = false;
  ui.locked = false;
  mockIPC((cmd) => (cmd === 'render_markdown' ? { html: '<p data-sourcepos="1:1-1:5">hello</p>', headings: [], hasMath: false, hasMermaid: false, frontMatter: null } : null));
});
afterEach(() => {
  cleanup();
  clearMocks();
});

describe('Workspace', () => {
  it('restores the reading position on the first switch to Preview and again when the render is already there', async () => {
    render(Workspace);
    await settle();
    setMode('preview', 'shortcut');
    await settle();
    expect(h.restore).toHaveBeenCalled();
    expect(h.restore.mock.calls[0]![2]).toBe(42);

    setMode('markdown', 'shortcut');
    await settle();
    h.restore.mockClear();
    // Same text: the page is drawn from the kept render inside the mount, before any listener could be attached.
    setMode('preview', 'shortcut');
    await settle();
    expect(h.restore).toHaveBeenCalled();
    expect(h.restore.mock.calls[0]![2]).toBe(42);
  });

  it('moves focus into the page for the shortcut and a click, but not for the arrow keys on the switch', async () => {
    render(Workspace);
    await settle();
    const radio = document.createElement('button');
    document.body.append(radio);

    radio.focus();
    setMode('preview', 'keyboard-radio');
    await settle();
    expect(document.activeElement).toBe(radio);

    setMode('markdown', 'keyboard-radio');
    await settle();
    expect(document.activeElement).toBe(radio);

    setMode('preview', 'shortcut');
    await settle();
    expect(document.activeElement).toBe(document.querySelector('.mf-preview'));

    radio.focus();
    setMode('markdown', 'pointer');
    await settle();
    expect(document.activeElement).toBe(document.querySelector('.cm-content'));
    radio.remove();
  });
});

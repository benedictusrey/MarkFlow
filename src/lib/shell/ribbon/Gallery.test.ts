import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ readText: async () => '', writeText: async () => {} }));

import { registerAllBuiltins } from '../../commands/builtin';
import { setActiveEditor } from '../../editor/active';
import { createEditor, type EditorHandle } from '../../editor/createEditor';
import { galleryFor } from './state.svelte';
import { registerRibbonGalleries } from './galleries';
import Gallery from './Gallery.svelte';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let host: HTMLElement;
let ed: EditorHandle;
let offs: Array<() => void>;
beforeEach(() => {
  mockIPC(() => null);
  offs = [registerAllBuiltins(), registerRibbonGalleries()];
  host = document.createElement('div');
  document.body.append(host);
  ed = createEditor(host, 'a line of text\n\nnext', { docId: 'd' });
  setActiveEditor(ed);
});
afterEach(() => {
  cleanup();
  setActiveEditor(null);
  ed.destroy();
  host.remove();
  offs.forEach((o) => o());
  clearMocks();
});
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('styles gallery', () => {
  it('lists Normal and the six heading levels, each drawn in its own heading style', () => {
    const entries = galleryFor('styles')!();
    expect(entries.map((e) => e.command)).toEqual(['format.heading0', 'format.heading1', 'format.heading2', 'format.heading3', 'format.heading4', 'format.heading5', 'format.heading6']);
    render(Gallery, { entries, label: 'Styles' });
    expect(screen.getAllByRole('button')).toHaveLength(7);
    expect(screen.getByRole('button', { name: 'Heading 2' }).querySelector('.sample')!.className).toContain('h2');
  });

  it('hover previews the style on the caret line only, leaving the document and its history alone, and leaving removes it', async () => {
    render(Gallery, { entries: galleryFor('styles')!(), label: 'Styles' });
    const h2 = screen.getByRole('button', { name: 'Heading 2' });
    await fireEvent.pointerEnter(h2);
    expect(ed.view.contentDOM.querySelector('.cm-md-pv2')?.textContent).toBe('a line of text');
    expect(ed.getText()).toBe('a line of text\n\nnext');
    await fireEvent.pointerLeave(h2);
    expect(ed.view.contentDOM.querySelector('.cm-md-pv2')).toBeNull();
    await fireEvent.focus(h2);
    expect(ed.view.contentDOM.querySelector('.cm-md-pv2')).toBeTruthy();
    await fireEvent.blur(h2);
    expect(ed.view.contentDOM.querySelector('.cm-md-pv2')).toBeNull();
  });

  it('a click applies the style and clears the preview', async () => {
    render(Gallery, { entries: galleryFor('styles')!(), label: 'Styles' });
    const h1 = screen.getByRole('button', { name: 'Heading 1' });
    await fireEvent.pointerEnter(h1);
    await fireEvent.click(h1);
    await settle();
    expect(ed.getText()).toBe('# a line of text\n\nnext');
    expect(ed.view.contentDOM.querySelector('.cm-md-pv1')).toBeNull();
  });
});

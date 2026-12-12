import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ readText: async () => '', writeText: async () => {} }));

import { registerAllBuiltins } from '../commands/builtin';
import { setActiveEditor } from '../editor/active';
import { createEditor, type EditorHandle } from '../editor/createEditor';
import { ui } from '../state/ui.svelte';
import GuideDialog from './dialogs/GuideDialog.svelte';
import ShortcutsDialog from './dialogs/ShortcutsDialog.svelte';
import WhatsNewDialog from './dialogs/WhatsNewDialog.svelte';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let off: () => void;
let host: HTMLElement;
let ed: EditorHandle | undefined;
beforeEach(() => {
  mockIPC((cmd, args) =>
    cmd === 'render_markdown' ? { html: `<h1>${(args as { text: string }).text.split('\n')[0]!.replace(/^#+ /, '')}</h1>`, headings: [], hasMath: false, hasMermaid: false, frontMatter: null } : null,
  );
  off = registerAllBuiltins();
  host = document.createElement('div');
  document.body.append(host);
  ui.dialog = null;
});
afterEach(() => {
  cleanup();
  setActiveEditor(null);
  ed?.destroy();
  ed = undefined;
  host.remove();
  off();
  clearMocks();
});
const settle = () => new Promise((r) => setTimeout(r, 20));

describe('Keyboard shortcuts', () => {
  it('lists every command that has a shortcut, in the platform’s words, and filters', async () => {
    render(ShortcutsDialog, { onclose: () => {} });
    expect(screen.getByRole('dialog')).toBeTruthy();
    const rows = screen.getAllByRole('row');
    expect(rows.length).toBeGreaterThan(40);
    expect(screen.getByRole('row', { name: /Bold.*Ctrl\+B/ })).toBeTruthy();
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'footnote' } });
    expect(screen.getAllByRole('row').length).toBe(2);
    expect(screen.getByRole('row', { name: /Footnote.*Ctrl\+Alt\+F/ })).toBeTruthy();
  });
  it('Print closes the list and opens the Print page', async () => {
    const { backstage } = await import('./backstage/backstageState.svelte');
    const onclose = vi.fn();
    render(ShortcutsDialog, { onclose });
    const print = screen.getByRole('button', { name: 'Print' }) as HTMLButtonElement;
    expect(print.disabled).toBe(false);
    await fireEvent.click(print);
    expect(onclose).toHaveBeenCalledOnce();
    expect(backstage.open && backstage.page).toBe('print');
    backstage.open = false;
  });
});

describe('Markdown guide', () => {
  it('is a searchable cheat sheet and Insert puts the example in the document', async () => {
    ed = createEditor(host, '', { docId: 'd' });
    setActiveEditor(ed);
    render(GuideDialog, { onclose: () => {} });
    await settle();
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'task' } });
    const buttons = await screen.findAllByRole('button', { name: /^Insert/ });
    expect(buttons.length).toBeGreaterThan(0);
    await fireEvent.click(buttons[0]!);
    await settle();
    expect(ed.getText()).toContain('- [ ]');
  });
  it('says so when nothing matches', async () => {
    render(GuideDialog, { onclose: () => {} });
    await settle();
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'qqqqqqq' } });
    expect(screen.getByText(/Nothing matches/)).toBeTruthy();
  });
});

describe('What’s new', () => {
  it('shows the bundled notes through the preview renderer', async () => {
    render(WhatsNewDialog, { onclose: () => {} });
    await vi.waitFor(() => expect(document.querySelector('.mf-prose h1')).toBeTruthy());
  });
});

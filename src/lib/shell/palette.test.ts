import { clearMocks } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindKeys } from '../commands/keymap';
import { register, type Command } from '../commands/registry';
import { bindKeyTips, keyTips } from './ribbon/tipsController.svelte';
import { documents } from '../state/documents.svelte';
import { closePicker, noteCommandRun, openPicker, picker } from '../state/picker.svelte';
import { isModalOpen } from '../state/modal';
import { settings } from '../state/settings.svelte';
import { workspace } from '../state/workspace.svelte';
import { mockBackend, settle } from './backstage/testSupport';
import CommandPalette from './CommandPalette.svelte';
import QuickOpen from './QuickOpen.svelte';

let offs: Array<() => void> = [];
const cmd = (c: Partial<Command> & { id: string; title: string }): Command => ({ run: () => {}, ...c });
const reg = (...list: Command[]) => list.forEach((c) => offs.push(register(c)));

beforeEach(() => {
  documents.reset();
  mockBackend({ recent_list: () => ({ files: [], folders: [] }) });
  workspace.root = null;
  workspace.index = null;
});
afterEach(() => {
  cleanup();
  offs.forEach((o) => o());
  offs = [];
  clearMocks();
  closePicker();
});

const options = () => screen.getAllByRole('option').map((o) => o.textContent?.replace(/\s+/g, ' ').trim());
const box = () => screen.getByRole('combobox') as HTMLInputElement;
const type = async (q: string) => {
  await fireEvent.input(box(), { target: { value: q } });
  await settle();
};

describe('command palette', () => {
  it('"sv as" finds Save as first', async () => {
    reg(cmd({ id: 'file.save', title: 'Save' }), cmd({ id: 'file.saveAs', title: 'Save as…' }), cmd({ id: 'file.saveAll', title: 'Save all' }), cmd({ id: 'edit.selectAll', title: 'Select all' }));
    render(CommandPalette);
    await settle();
    await type('sv as');
    expect(options()[0]).toMatch(/^Save as…/);
    expect(options()).toHaveLength(1);
  });

  it('lists what is visible, hides what its condition hides, and shows the shortcut', async () => {
    reg(cmd({ id: 'a.shown', title: 'Alpha', keys: ['Mod-Shift-s'] }), cmd({ id: 'a.hidden', title: 'Beta', when: () => false }), cmd({ id: 'palette.open', title: 'Command palette' }));
    render(CommandPalette);
    await settle();
    expect(options()).toEqual(['Alpha Ctrl+Shift+S']);
  });

  it('shows the hint of a command under its title', async () => {
    reg(cmd({ id: 'a.hinted', title: 'Never send', hint: () => 'Could not read the setting' }), cmd({ id: 'a.plain', title: 'Plain', hint: () => undefined }));
    render(CommandPalette);
    await settle();
    expect(options()).toContain('Never send Could not read the setting');
    expect(options()).toContain('Plain');
  });

  it('shows a command that cannot run dimmed, and Enter on it runs nothing and says why', async () => {
    const run = vi.fn();
    reg(cmd({ id: 'a.off', title: 'Dimmed command', enabled: () => false, disabledReason: 'Not available yet', run }));
    render(CommandPalette);
    await settle();
    const row = screen.getByRole('option');
    expect(row.getAttribute('aria-disabled')).toBe('true');
    await fireEvent.keyDown(box(), { key: 'Enter' });
    await fireEvent.click(row);
    await settle();
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('Dimmed command: Not available yet');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('runs the chosen command after closing, and remembers it', async () => {
    const run = vi.fn();
    reg(cmd({ id: 'a.run', title: 'Run me', run }));
    openPicker('palette');
    render(CommandPalette);
    await settle();
    await fireEvent.keyDown(box(), { key: 'Enter' });
    await settle();
    expect(run).toHaveBeenCalledTimes(1);
    expect(picker.kind).toBeNull();
    expect(settings.ui.recentCommands).toEqual(['a.run']);
  });

  it('puts the recently used first when nothing is typed, newest first, then the rest by title', async () => {
    reg(cmd({ id: 'c', title: 'Charlie' }), cmd({ id: 'a', title: 'Alpha' }), cmd({ id: 'b', title: 'Bravo' }), cmd({ id: 'd', title: 'Delta' }));
    settings.ui.recentCommands = ['d', 'b'];
    render(CommandPalette);
    await settle();
    expect(options()).toEqual(['Delta', 'Bravo', 'Alpha', 'Charlie']);
  });

  it('keeps the last 20, newest first, without duplicates', () => {
    for (let i = 0; i < 25; i++) noteCommandRun(`c${i}`);
    noteCommandRun('c10');
    expect(settings.ui.recentCommands).toHaveLength(20);
    expect(settings.ui.recentCommands[0]).toBe('c10');
    expect(new Set(settings.ui.recentCommands).size).toBe(20);
  });

  it('moves with the arrow keys, closes on Escape and counts as a modal while open', async () => {
    reg(cmd({ id: 'a', title: 'Alpha' }), cmd({ id: 'b', title: 'Bravo' }));
    openPicker('palette');
    const { unmount } = render(CommandPalette);
    await settle();
    expect(isModalOpen()).toBe(true);
    expect(box().getAttribute('aria-activedescendant')).toBe('picker-opt-0');
    await fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(box().getAttribute('aria-activedescendant')).toBe('picker-opt-1');
    expect(screen.getAllByRole('option')[1]!.getAttribute('aria-selected')).toBe('true');
    await fireEvent.keyDown(box(), { key: 'Escape' });
    expect(picker.kind).toBeNull();
    unmount();
    expect(isModalOpen()).toBe(false);
  });
});

describe('quick open', () => {
  const files = ['C:\\docs\\notes\\meeting.md', 'C:\\docs\\readme.md', 'C:\\docs\\todo.txt'];

  it('lists recent files, then the folder, and finds a file by part of its name', async () => {
    mockBackend({
      recent_list: () => ({ files: [{ path: 'C:\\docs\\todo.txt', pinned: false, lastOpened: 1, exists: true }], folders: [] }),
      workspace_index: () => ({ files, truncated: false }),
    });
    workspace.root = 'C:\\docs';
    render(QuickOpen);
    await settle();
    await settle();
    expect(options().map((o) => o?.split(' ')[0])).toEqual(['todo.txt', 'meeting.md', 'readme.md']);
    await type('mtg');
    expect(options()[0]).toMatch(/^meeting\.md/);
    await type('read');
    expect(options()[0]).toMatch(/^readme\.md/);
  });

  it('opens the chosen file on Enter', async () => {
    const calls = mockBackend({
      recent_list: () => ({ files: [], folders: [] }),
      workspace_index: () => ({ files, truncated: false }),
      doc_open: (a) => ({ path: a.path, text: '# x\n', encoding: 'utf-8', bom: false, eol: 'lf', mixedEol: false, lossy: false, mtime: 1 }),
      recent_add: () => null,
    });
    workspace.root = 'C:\\docs';
    openPicker('quick');
    render(QuickOpen);
    await settle();
    await settle();
    await type('readme');
    await fireEvent.keyDown(box(), { key: 'Enter' });
    await settle();
    expect(calls.of('doc_open')).toEqual([{ path: 'C:\\docs\\readme.md' }]);
    expect(documents.active.path).toBe('C:\\docs\\readme.md');
    expect(picker.kind).toBeNull();
  });

  it('says calmly when the index hit its cap', async () => {
    mockBackend({ recent_list: () => ({ files: [], folders: [] }), workspace_index: () => ({ files, truncated: true }) });
    workspace.root = 'C:\\docs';
    render(QuickOpen);
    await settle();
    await settle();
    expect(screen.getByRole('status').textContent).toBe('Showing the first 20,000 files in this folder. Type more of the name to narrow it.');
  });

  it('points to Open folder when there is no folder', async () => {
    render(QuickOpen);
    await settle();
    expect(screen.getByRole('status').textContent).toMatch(/Open a folder/);
  });
});

describe('Alt+Q', () => {
  it('opens the palette, and letting go of Alt afterwards does not show KeyTips', async () => {
    reg(cmd({ id: 'palette.open', title: 'Command palette', keys: ['Alt-q'], run: () => openPicker('palette') }));
    const stopKeys = bindKeys(window);
    const stopTips = bindKeyTips(window);
    try {
      await fireEvent.keyDown(window, { key: 'Alt', code: 'AltLeft', altKey: true });
      await fireEvent.keyDown(window, { key: 'q', code: 'KeyQ', altKey: true });
      expect(picker.kind).toBe('palette');
      render(CommandPalette);
      await settle();
      expect(isModalOpen()).toBe(true);
      await fireEvent.keyUp(window, { key: 'Alt', code: 'AltLeft' });
      expect(keyTips.level).toBe('off');
    } finally {
      stopKeys();
      stopTips();
    }
  });
});

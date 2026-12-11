import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { register, type Command } from '../commands/registry';
import { documents } from '../state/documents.svelte';
import { defaultSettings, settings } from '../state/settings.svelte';
import { ui } from '../state/ui.svelte';
import TitleBar from './TitleBar.svelte';

let offs: Array<() => void> = [];
let windowCalls: string[];
let maximized: boolean;
const reg = (cmd: Partial<Command> & { id: string }) => offs.push(register({ title: cmd.id, run: () => {}, ...cmd }));
const byLabel = (re: RegExp) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => re.test(b.getAttribute('aria-label') ?? ''))!;
const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
    await tick();
  }
};

beforeEach(() => {
  windowCalls = [];
  mockWindows('main');
  maximized = false;
  mockIPC((cmd) => {
    if (cmd.startsWith('plugin:window|')) {
      windowCalls.push(cmd.slice('plugin:window|'.length));
      if (cmd === 'plugin:window|is_maximized') return maximized;
      return null;
    }
    if (cmd === 'windows_11_build') return 0;
    return null;
  });
  documents.reset();
  Object.assign(settings, defaultSettings());
  ui.mode = 'markdown';
  ui.split = false;
  ui.locked = false;
});
afterEach(() => {
  cleanup();
  offs.splice(0).forEach((off) => off());
  clearMocks();
});

describe('title bar', () => {
  it('is a drag region with the app mark and the window title', async () => {
    const { container } = render(TitleBar);
    await settle();
    const bar = container.querySelector('header')!;
    expect(bar.hasAttribute('data-tauri-drag-region')).toBe(true);
    expect(bar.querySelector('img')?.getAttribute('alt')).toBe('');
    expect(bar.textContent).toContain('Untitled');
    expect(bar.textContent).toContain('MarkFlow');
    // Controls are not part of the drag region.
    expect(byLabel(/^Close/).hasAttribute('data-tauri-drag-region')).toBe(false);
  });

  it('shows Edited next to the name of a document with unsaved changes', async () => {
    const { container } = render(TitleBar);
    await settle();
    expect(container.querySelector('.edited')).toBeNull();
    documents.setText(documents.active.id, 'typed');
    await settle();
    expect(container.querySelector('.edited')?.textContent).toBe('Edited');
  });
});

describe('Quick Access Toolbar', () => {
  it('renders the configured commands in order, each a labelled button', async () => {
    reg({ id: 'file.save', title: 'Save', keys: ['Mod-s'], icon: 'save' });
    reg({ id: 'edit.undo', title: 'Undo', icon: 'undo-2' });
    reg({ id: 'edit.redo', title: 'Redo', icon: 'redo-2' });
    const { container } = render(TitleBar);
    await settle();
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')];
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Save (Ctrl+S)', 'Undo', 'Redo']);
    expect(buttons[0]!.querySelector('svg')).not.toBeNull();
  });

  it('follows the setting, and leaves out commands that do not exist', async () => {
    reg({ id: 'file.save', title: 'Save' });
    reg({ id: 'file.new', title: 'New' });
    settings.ui.qat = ['file.new', 'nope.missing', 'file.save'];
    const { container } = render(TitleBar);
    await settle();
    expect([...container.querySelectorAll('[role="toolbar"] button')].map((b) => b.getAttribute('aria-label'))).toEqual(['New', 'Save']);
  });

  it('reflects a disabled command, runs an enabled one on click, and picks up a command registered later', async () => {
    const run = vi.fn();
    let on = false;
    reg({ id: 'file.save', title: 'Save', run });
    reg({ id: 'edit.undo', title: 'Undo', enabled: () => on });
    const { container } = render(TitleBar);
    await settle();
    const undo = byLabel(/^Undo/);
    expect(undo.disabled).toBe(true);
    expect(byLabel(/^Save/).disabled).toBe(false);
    await fireEvent.click(byLabel(/^Save/));
    expect(run).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('[role="toolbar"] button')).toHaveLength(2);
    reg({ id: 'edit.redo', title: 'Redo' });
    await settle();
    expect(container.querySelectorAll('[role="toolbar"] button')).toHaveLength(3);
  });
});

describe('search box', () => {
  it('is disabled while no command palette is registered, and opens it once there is one', async () => {
    const run = vi.fn();
    render(TitleBar);
    await settle();
    const box = byLabel(/^Search commands/);
    expect(box.disabled).toBe(true);
    expect(box.textContent).toContain('Search commands');
    expect(box.textContent).toContain('Alt+Q');
    reg({ id: 'palette.open', title: 'Command palette', run });
    await settle();
    expect(box.disabled).toBe(false);
    await fireEvent.click(box);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('shows the palette shortcut once the command has one', async () => {
    reg({ id: 'palette.open', title: 'Command palette', keys: ['Mod-Shift-p'] });
    render(TitleBar);
    await settle();
    expect(byLabel(/^Search commands/).textContent).toContain('Ctrl+Shift+P');
  });
});

describe('window buttons', () => {
  it('are named and sit in order at the end of the bar', async () => {
    const { container } = render(TitleBar);
    await settle();
    const names = [...container.querySelectorAll('.controls button')].map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Minimise', 'Maximise', 'Close']);
  });

  it('minimise, maximise and close call the window', async () => {
    render(TitleBar);
    await settle();
    await fireEvent.click(byLabel(/^Minimise/));
    await fireEvent.click(byLabel(/^Maximise/));
    await fireEvent.click(byLabel(/^Close/));
    await settle();
    expect(windowCalls).toContain('minimize');
    expect(windowCalls).toContain('toggle_maximize');
    expect(windowCalls).toContain('close');
  });

  it('offer Restore down while the window is maximised', async () => {
    maximized = true;
    render(TitleBar);
    await settle();
    expect(byLabel(/^Restore/)).toBeTruthy();
    expect(document.querySelector('[aria-label="Maximise"]')).toBeNull();
  });
});

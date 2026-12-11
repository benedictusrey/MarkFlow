import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { readFileSync } from 'node:fs';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerEditCommands } from '../../commands/builtin/edit';
import { registerFormatCommands } from '../../commands/builtin/format';
import { registerInsertCommands } from '../../commands/builtin/insert';
import { registerViewCommands } from '../../commands/builtin/view';
import { bindKeys } from '../../commands/keymap';
import { register } from '../../commands/registry';
import { notifyActiveChanged, setActiveEditor } from '../../editor/active';
import { editorContext, trackEditor } from '../../editor/context';
import { createEditor, type EditorHandle } from '../../editor/createEditor';
import { defaultSettings, settings } from '../../state/settings.svelte';
import { ui } from '../../state/ui.svelte';
import { noteSyntheticAlt } from '../altGuard';
import Ribbon from './Ribbon.svelte';
import { ribbon } from './state.svelte';
import type { RibbonTabDef } from './types';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

// ---- jsdom has no layout: the ribbon measures through these ----------------------------------------------

const WIDTHS = { full: 260, compact: 220, flyout: 48 } as const;
const roCallbacks: Array<{ cb: ResizeObserverCallback; target: Element }> = [];
class FakeResizeObserver {
  constructor(private cb: ResizeObserverCallback) {}
  observe(target: Element) {
    roCallbacks.push({ cb: this.cb, target });
  }
  unobserve() {}
  disconnect() {
    for (let i = roCallbacks.length - 1; i >= 0; i--) if (roCallbacks[i]!.cb === this.cb) roCallbacks.splice(i, 1);
  }
}
const rect = (width: number) => ({ x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0, width, height: 0, toJSON: () => ({}) }) as DOMRect;
const realRect = HTMLElement.prototype.getBoundingClientRect;
const realLeft = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft')!;
const realWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!;

/** The window got `width` px wide: tell whoever observes the ribbon body. */
async function resizeTo(width: number) {
  for (const { cb, target } of [...roCallbacks]) {
    cb([{ target, contentRect: { width } as DOMRectReadOnly } as ResizeObserverEntry], {} as ResizeObserver);
  }
  await settle();
}
const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
    await tick();
  }
};
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const level = (group: string) => document.querySelector<HTMLElement>(`[data-group="${group}"]`)?.dataset.level;
const tips = () => [...document.querySelectorAll('.keytip')].map((e) => e.textContent);
const key = (name: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(window, { key: name, ...init });
const keyUp = (name: string, init: KeyboardEventInit = {}) => fireEvent.keyUp(window, { key: name, ...init });
const tapAlt = async () => {
  await key('Alt', { altKey: true });
  await keyUp('Alt');
  await settle();
};

let offs: Array<() => void>;
let host: HTMLElement | undefined;
let ed: EditorHandle | undefined;
let stopTrack: (() => void) | undefined;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.classList.contains('group')) return rect(WIDTHS[(this.dataset.level as keyof typeof WIDTHS) ?? 'full']);
    return realRect.call(this);
  };
  // Tab buttons: 80 px wide, side by side in the order they appear.
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute('role') === 'tab' ? [...(this.parentElement?.children ?? [])].indexOf(this) * 100 : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute('role') === 'tab' ? 80 : 0;
    },
  });
  mockIPC((cmd, args) => {
    if (cmd === 'settings_set') {
      const patch = (args as { patch: { ui?: Record<string, unknown> } }).patch;
      return { ...settings, ui: { ...settings.ui, ...patch.ui } };
    }
    return null;
  });
  Object.assign(settings, defaultSettings());
  ui.mode = 'markdown';
  ui.split = false;
  ui.locked = false;
  ribbon.tab = 'home';
  ribbon.open = false;
  roCallbacks.length = 0;
  offs = [registerEditCommands(), registerFormatCommands(), registerInsertCommands(), registerViewCommands(), bindKeys(window)];
});
afterEach(() => {
  cleanup();
  stopTrack?.();
  ed?.destroy();
  host?.remove();
  ed = undefined;
  host = undefined;
  stopTrack = undefined;
  setActiveEditor(null);
  offs.forEach((off) => off());
  vi.unstubAllGlobals();
  HTMLElement.prototype.getBoundingClientRect = realRect;
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', realLeft);
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', realWidth);
  clearMocks();
});

async function withEditor(doc: string) {
  host = document.createElement('div');
  document.body.append(host);
  ed = createEditor(host, doc);
  stopTrack = trackEditor(ed);
  setActiveEditor(ed);
  await frame();
}

async function mount(props: { tabs?: RibbonTabDef[] } = {}) {
  const view = render(Ribbon, props);
  await settle();
  return view;
}

describe('ribbon framework', () => {
  it('lists the tabs whose commands exist, and nothing else', async () => {
    await mount();
    const names = screen.getAllByRole('tab').map((t) => t.textContent?.trim());
    expect(names).toEqual(['Home', 'Insert', 'View']);
    expect(screen.getByRole('tablist')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Home' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('toolbar')).toBeTruthy();
  });

  it('groups the Home commands that are registered, each with an accessible name', async () => {
    await mount();
    expect(screen.getByRole('group', { name: 'Text' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Paragraph' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Bold/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Go to line/ })).toBeTruthy();
  });

  it('leaves out items whose command is not registered, and groups and tabs left empty', async () => {
    const tabs: RibbonTabDef[] = [
      {
        id: 'home',
        label: 'ribbon.tab.home',
        keyTip: 'H',
        groups: [
          { id: 'a', label: 'ribbon.group.text', priority: 1, items: [{ kind: 'button', command: 'nope.missing' }, { kind: 'button', command: 'view.lock' }] },
          { id: 'b', label: 'ribbon.group.editing', priority: 2, items: [{ kind: 'button', command: 'nope.alsoMissing' }] },
        ],
      },
      { id: 'ghost', label: 'ribbon.tab.view', keyTip: 'G', groups: [{ id: 'c', label: 'ribbon.group.mode', priority: 1, items: [{ kind: 'button', command: 'nope.missing' }] }] },
    ];
    await mount({ tabs });
    expect(document.querySelectorAll('[data-group]').length).toBe(1);
    expect(document.querySelectorAll('[role="toolbar"] [data-cmd]').length).toBe(1);
    expect(screen.getAllByRole('tab').length).toBe(1);
  });

  it('shows enabled and checked state from the command', async () => {
    ui.locked = true;
    await mount({
      tabs: [{ id: 'view', label: 'ribbon.tab.view', keyTip: 'W', groups: [{ id: 'mode', label: 'ribbon.group.mode', priority: 1, items: [{ kind: 'button', command: 'view.lock' }, { kind: 'button', command: 'format.bold' }] }] }],
    });
    ribbon.tab = 'view';
    await settle();
    expect(screen.getByRole('button', { name: /^Lock/ }).getAttribute('aria-pressed')).toBe('true');
    // No editor is mounted, so formatting is off.
    expect((screen.getByRole('button', { name: /^Bold/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps the File tab disabled until the backstage command exists', async () => {
    await mount();
    const file = screen.getByRole('button', { name: 'File' }) as HTMLButtonElement;
    expect(file.disabled).toBe(true);
    const off = register({ id: 'backstage.open', title: 'File', run: () => {} });
    offs.push(off);
    await settle();
    expect((screen.getByRole('button', { name: 'File' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('adaptive layout', () => {
  it('shows every group expanded at 1400 px', async () => {
    await mount();
    await resizeTo(1400);
    for (const g of ['clipboard', 'text', 'paragraph', 'editing']) expect(level(g)).toBe('full');
  });

  it('folds the lowest-priority groups into flyout buttons at 800 px', async () => {
    await mount();
    await resizeTo(800);
    expect(level('editing')).toBe('flyout');
    expect(level('text')).not.toBe('flyout');
    expect(level('paragraph')).not.toBe('flyout');
    const flyout = document.querySelector<HTMLButtonElement>('[data-group="editing"] .flyout-btn')!;
    expect(flyout.getAttribute('aria-haspopup')).toBe('dialog');
    // And back again when the window grows.
    await resizeTo(1400);
    expect(level('editing')).toBe('full');
  });

  it('opens a folded group in a flyout holding its commands', async () => {
    await mount();
    await resizeTo(800);
    const flyout = document.querySelector<HTMLButtonElement>('[data-group="editing"] .flyout-btn')!;
    await fireEvent.click(flyout);
    await settle();
    const pop = screen.getByRole('dialog', { name: 'Editing' });
    expect(pop.querySelector('[data-cmd="edit.gotoLine"]')).not.toBeNull();
  });
});

describe('modes', () => {
  it('renders one 32 px row in simplified mode and tabs only in auto-hide', async () => {
    settings.ui.ribbonMode = 'simplified';
    await mount();
    expect(document.querySelector<HTMLElement>('.ribbon')!.dataset.mode).toBe('simplified');
    expect(screen.getByRole('toolbar')).toBeTruthy();
    settings.ui.ribbonMode = 'autoHide';
    await settle();
    expect(screen.queryByRole('toolbar')).toBeNull();
    await fireEvent.click(screen.getByRole('tab', { name: 'Home' }));
    await settle();
    expect(screen.getByRole('toolbar')).toBeTruthy();
    await fireEvent.keyDown(screen.getByRole('toolbar'), { key: 'Escape' });
    await settle();
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('switches mode from the chevron menu', async () => {
    await mount();
    await fireEvent.click(screen.getByRole('button', { name: 'Ribbon display options' }));
    await settle();
    await fireEvent.click(screen.getByRole('menuitemradio', { name: 'Simplified' }));
    await settle();
    expect(settings.ui.ribbonMode).toBe('simplified');
  });

  it('Ctrl+F1 collapses to auto-hide and restores the mode it came from', async () => {
    settings.ui.ribbonMode = 'simplified';
    await mount();
    await key('F1', { ctrlKey: true });
    await settle();
    expect(settings.ui.ribbonMode).toBe('autoHide');
    await key('F1', { ctrlKey: true });
    await settle();
    expect(settings.ui.ribbonMode).toBe('simplified');
  });
});

describe('tabs', () => {
  it('slides one underline to the selected tab with a transform', async () => {
    await mount();
    const bar = document.querySelector<HTMLElement>('.indicator')!;
    expect(bar.style.transform).toBe('translateX(0px) scaleX(80)');
    await fireEvent.click(screen.getByRole('tab', { name: 'Insert' }));
    await settle();
    expect(bar.style.transform).toBe('translateX(100px) scaleX(80)');
    expect(screen.getByRole('tab', { name: 'Insert' }).getAttribute('aria-selected')).toBe('true');
    expect(document.querySelectorAll('.indicator').length).toBe(1);
  });

  it('moves between tabs with the arrow keys, one tab stop at a time', async () => {
    await mount();
    const home = screen.getByRole('tab', { name: 'Home' });
    const insert = screen.getByRole('tab', { name: 'Insert' });
    expect(home.tabIndex).toBe(0);
    expect(insert.tabIndex).toBe(-1);
    home.focus();
    await fireEvent.keyDown(home, { key: 'ArrowRight' });
    await settle();
    expect(document.activeElement).toBe(insert);
    expect(insert.getAttribute('aria-selected')).toBe('true');
    expect(insert.tabIndex).toBe(0);
    expect(home.tabIndex).toBe(-1);
    expect(document.querySelector<HTMLElement>('.indicator')!.classList.contains('instant')).toBe(true);
  });

  it('moves between a panel\'s commands with the arrow keys', async () => {
    await withEditor('text');
    await mount();
    const all = [...document.querySelectorAll<HTMLButtonElement>('[role="toolbar"] [data-roving]')];
    expect(all.filter((b) => b.getAttribute('tabindex') === '0').length).toBe(1);
    const buttons = all.filter((b) => !b.classList.contains('flyout-btn') && !b.disabled);
    buttons[0]!.focus();
    await fireEvent.keyDown(buttons[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(buttons[1]);
    expect(buttons[1]!.tabIndex).toBe(0);
    expect(buttons[0]!.tabIndex).toBe(-1);
  });

  it('shows a tooltip with the name and shortcut after half a second of hovering', async () => {
    await mount();
    const bold = screen.getByRole('button', { name: /^Bold/ });
    await fireEvent.pointerEnter(bold);
    await new Promise((r) => setTimeout(r, 120));
    expect(document.querySelector('.tooltip')).toBeNull();
    await new Promise((r) => setTimeout(r, 480));
    await settle();
    const tip = document.querySelector('.tooltip')!;
    expect(tip.textContent).toContain('Bold');
    expect(tip.textContent).toContain('Ctrl+B');
    await fireEvent.pointerLeave(bold);
    await settle();
    expect(document.querySelector('.tooltip')).toBeNull();
  });
});

describe('ribbon state', () => {
  it('disables Bold when editing is locked, and when the editor goes read-only, with nothing else changing', async () => {
    await withEditor('text');
    await mount();
    const bold = () => screen.getByRole('button', { name: /^Bold/ }) as HTMLButtonElement;
    expect(bold().disabled).toBe(false);
    ui.locked = true;
    await settle();
    expect(bold().disabled).toBe(true);
    ui.locked = false;
    await settle();
    expect(bold().disabled).toBe(false);
    ed!.setOptions({ readOnly: true });
    notifyActiveChanged();
    await settle();
    expect(bold().disabled).toBe(true);
  });

  it('enables the buttons when the editor appears after the ribbon', async () => {
    await mount();
    expect((screen.getByRole('button', { name: /^Bold/ }) as HTMLButtonElement).disabled).toBe(true);
    await withEditor('text');
    await settle();
    expect((screen.getByRole('button', { name: /^Bold/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('closes the dropped-down Auto-hide body when focus goes outside the ribbon', async () => {
    settings.ui.ribbonMode = 'autoHide';
    await mount();
    await fireEvent.click(screen.getByRole('tab', { name: 'Home' }));
    await settle();
    expect(screen.getByRole('toolbar')).toBeTruthy();
    const outside = document.createElement('button');
    document.body.append(outside);
    await fireEvent.focusOut(screen.getByRole('tab', { name: 'Home' }), { relatedTarget: outside });
    await settle();
    expect(screen.queryByRole('toolbar')).toBeNull();
    outside.remove();
  });
});

describe('contextual tabs', () => {
  it('shows the Table tab only while the caret is inside a table', async () => {
    const doc = 'Intro\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
    await withEditor(doc);
    await mount();
    expect(screen.queryByRole('tab', { name: 'Table' })).toBeNull();
    ed!.view.dispatch({ selection: { anchor: doc.indexOf('| 1') + 2 } });
    await frame();
    await settle();
    const tab = screen.getByRole('tab', { name: 'Table' });
    expect(tab.classList.contains('contextual')).toBe(true);
    expect([...editorContext().kinds]).toEqual(['table']);
    ed!.view.dispatch({ selection: { anchor: 2 } });
    await frame();
    await settle();
    expect(screen.queryByRole('tab', { name: 'Table' })).toBeNull();
  });

  it('falls back to a regular tab when the selected contextual tab goes away', async () => {
    const doc = 'Intro\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
    await withEditor(doc);
    await mount();
    ed!.view.dispatch({ selection: { anchor: doc.indexOf('| 1') + 2 } });
    await frame();
    await settle();
    await fireEvent.click(screen.getByRole('tab', { name: 'Table' }));
    await settle();
    expect(screen.getByRole('tab', { name: 'Table' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: /^Format table/ })).toBeTruthy();
    ed!.view.dispatch({ selection: { anchor: 2 } });
    await frame();
    await settle();
    expect(screen.getByRole('tab', { name: 'Home' }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('KeyTips', () => {
  beforeEach(() => {
    offs.push(register({ id: 'backstage.open', title: 'File', run: () => {} }));
  });

  it('shows the tab badges on a tap of Alt', async () => {
    await mount();
    await tapAlt();
    expect(tips()).toEqual(['F', 'H', 'N', 'W']);
  });

  it('also opens on F10', async () => {
    await mount();
    await key('F10');
    await settle();
    expect(tips()).toEqual(['F', 'H', 'N', 'W']);
  });

  it('shows the Home command badges after H, and Esc steps back a level, then dismisses', async () => {
    await mount();
    await tapAlt();
    await key('h');
    await settle();
    const home = tips();
    expect(home).toContain('B');
    expect(home).not.toContain('F');
    expect(new Set(home).size).toBe(home.length);
    await key('Escape');
    await settle();
    expect(tips()).toEqual(['F', 'H', 'N', 'W']);
    await key('Escape');
    await settle();
    expect(tips()).toEqual([]);
  });

  it('runs a command from its badge, as a shortcut', async () => {
    const seen: Array<string | undefined> = [];
    offs.push(register({ id: 'test.probe', title: 'Probe', run: (ctx) => void seen.push(ctx.source) }));
    await mount({ tabs: [{ id: 'home', label: 'ribbon.tab.home', keyTip: 'H', groups: [{ id: 'g', label: 'ribbon.group.text', priority: 1, items: [{ kind: 'button', command: 'test.probe', keyTip: 'P' }] }] }] });
    await tapAlt();
    await key('h');
    await settle();
    await key('p');
    await settle();
    expect(seen).toEqual(['shortcut']);
    expect(tips()).toEqual([]);
  });

  it('opens the flyout of a folded group and shows the badges of its commands', async () => {
    await mount();
    await resizeTo(800);
    await tapAlt();
    await key('h');
    await settle();
    const outer = tips();
    expect(outer.length).toBeGreaterThan(1);
    const flyoutTip = document.querySelector<HTMLElement>('[data-group="editing"] .flyout-btn')!.dataset.tipId!;
    expect(flyoutTip).toBeTruthy();
    const letter = [...document.querySelectorAll<HTMLElement>('.keytip')].find((b) => b.dataset.for === flyoutTip)!.textContent!;
    await key(letter.toLowerCase());
    await settle();
    expect(screen.getByRole('dialog', { name: 'Editing' })).toBeTruthy();
    expect(tips().length).toBeGreaterThan(0);
  });

  it('is dismissed by a click, a blur, a composition and unrelated typing', async () => {
    await mount();
    for (const dismiss of [
      () => fireEvent.pointerDown(document.body),
      () => fireEvent.blur(window),
      () => fireEvent.compositionStart(document.body),
      () => key('ArrowDown'),
    ]) {
      await tapAlt();
      expect(tips().length).toBeGreaterThan(0);
      await dismiss();
      await settle();
      expect(tips()).toEqual([]);
    }
  });

  it('does not open when another key went down between Alt down and up', async () => {
    await mount();
    await key('Alt', { altKey: true });
    await key('q', { altKey: true });
    await keyUp('Alt');
    await settle();
    expect(tips()).toEqual([]);
  });

  it('does not take Alt held for a click or a wheel turn for a tap', async () => {
    await mount();
    await key('Alt', { altKey: true });
    await fireEvent.pointerDown(document.body);
    await keyUp('Alt');
    await settle();
    expect(tips()).toEqual([]);
    await key('Alt', { altKey: true });
    await fireEvent.wheel(document.body);
    await keyUp('Alt');
    await settle();
    expect(tips()).toEqual([]);
  });

  it('keeps the flyout open when the pointer goes down inside it, so the click lands', async () => {
    await withEditor('text');
    await mount();
    await resizeTo(800);
    await tapAlt();
    await key('h');
    await settle();
    const id = document.querySelector<HTMLElement>('[data-group="editing"] .flyout-btn')!.dataset.tipId!;
    const letter = [...document.querySelectorAll<HTMLElement>('.keytip')].find((b) => b.dataset.for === id)!.textContent!;
    await key(letter.toLowerCase());
    await settle();
    const item = screen.getByRole('dialog', { name: 'Editing' }).querySelector('[data-cmd]')!;
    await fireEvent.pointerDown(item);
    await settle();
    expect(tips()).toEqual([]);
    expect(screen.queryByRole('dialog', { name: 'Editing' })).not.toBeNull();
  });

  it('ignores the synthetic Alt tap of the Snap Layouts helper', async () => {
    await mount();
    noteSyntheticAlt();
    await tapAlt();
    expect(tips()).toEqual([]);
  });

  it('stays off while a dialog is open', async () => {
    const { enterModal } = await import('../../state/modal');
    const leave = enterModal();
    await mount();
    await tapAlt();
    expect(tips()).toEqual([]);
    leave();
  });
});

describe('hit areas', () => {
  it('never lets a small button reach into the one above or below it', () => {
    const css = readFileSync('src/lib/shell/ribbon/RibbonItem.svelte', 'utf8');
    expect(css).not.toMatch(/inset-block:\s*-/);
    expect(css).not.toMatch(/(top|bottom|inset-block-start|inset-block-end):\s*-\d/);
    expect(css).not.toMatch(/\.btn\.small::after/);
  });
});

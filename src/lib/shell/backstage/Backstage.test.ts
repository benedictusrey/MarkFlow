import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { registerAllBuiltins } from '../../commands/builtin';
import { execute, get } from '../../commands/registry';
import { documents } from '../../state/documents.svelte';
import { enterModal, isModalOpen } from '../../state/modal';
import Backstage from './Backstage.svelte';
import { backstage, openBackstage } from './backstageState.svelte';
import { mockBackend, settle } from './testSupport';

let offs: Array<() => void> = [];

beforeEach(() => {
  mockBackend({
    recent_list: () => ({ files: [], folders: [] }),
    templates_list: () => [],
  });
  documents.reset();
  backstage.open = false;
  backstage.mounted = false;
  backstage.page = 'new';
  offs = [registerAllBuiltins()];
});
afterEach(() => {
  cleanup();
  offs.forEach((off) => off());
  clearMocks();
});

const key = (init: KeyboardEventInit, target: EventTarget = document.activeElement ?? document.body) => {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};

describe('backstage.open', () => {
  it('is a live command, not bound to a key', () => {
    const cmd = get('backstage.open')!;
    expect(cmd.enabled).toBeUndefined();
    expect(cmd.keys).toBeUndefined();
  });

  it('opens on the page named by its argument, and keeps the last page without one', async () => {
    await execute('backstage.open', 'about');
    expect(backstage.open).toBe(true);
    expect(backstage.page).toBe('about');
    backstage.open = false;
    await execute('backstage.open');
    expect(backstage.page).toBe('about');
    await execute('backstage.open', 'not-a-page');
    expect(backstage.page).toBe('about');
    expect(openBackstage).toBeTypeOf('function');
  });

  it('Preferences, Version history and About open their own pages', async () => {
    for (const [id, page] of [['backstage.preferences', 'preferences'], ['backstage.history', 'history'], ['help.about', 'about']] as const) {
      backstage.open = false;
      await execute(id);
      expect(backstage.page, id).toBe(page);
      expect(backstage.open, id).toBe(true);
    }
  });
});

describe('export.text', () => {
  it('is live and goes through the save dialog (nothing is written when it is cancelled)', async () => {
    const calls = mockBackend({
      render_markdown: () => ({ html: '<p>Hi</p>', headings: [], hasMath: false, hasMermaid: false, frontMatter: null }),
      dialog_save: () => null,
    });
    documents.setText(documents.active.id, 'Hi');
    expect(await execute('export.text')).toBe(true);
    await settle();
    expect(calls.of('dialog_save')).toEqual([{ defaultName: 'Untitled.txt', defaultDir: null }]);
    expect(calls.of('doc_save')).toHaveLength(0);
  });
});

describe('Backstage', () => {
  it('names the page, marks it current and shows its content', async () => {
    await execute('backstage.open', 'save');
    render(Backstage);
    await settle();
    expect(screen.getByRole('dialog', { name: 'File' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save', current: 'page' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Save as…/ })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(backstage.page).toBe('export');
    expect(screen.getByRole('heading', { level: 2, name: 'Export' })).toBeTruthy();
  });

  it('is modal while it is up: the shortcut flag is set, focus moves in, and Tab stays inside', async () => {
    const before = document.createElement('button');
    document.body.append(before);
    before.focus();
    await execute('backstage.open', 'close');
    render(Backstage);
    await settle();
    expect(isModalOpen()).toBe(true);
    const root = screen.getByRole('dialog', { name: 'File' });
    expect(root.contains(document.activeElement)).toBe(true);
    const items = [...root.querySelectorAll<HTMLElement>('button:not([disabled])')];
    items.at(-1)!.focus();
    const e = key({ key: 'Tab' });
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[0]);
    items[0]!.focus();
    key({ key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(items.at(-1));
    before.remove();
  });

  it('Esc leaves and puts the focus back on what had it', async () => {
    const before = document.createElement('button');
    before.textContent = 'before';
    document.body.append(before);
    before.focus();
    await execute('backstage.open');
    render(Backstage);
    await settle();
    expect(document.activeElement).not.toBe(before);
    key({ key: 'Escape' });
    await settle();
    expect(backstage.open).toBe(false);
    expect(backstage.mounted).toBe(false);
    expect(isModalOpen()).toBe(false);
    expect(document.activeElement).toBe(before);
    before.remove();
  });

  it('the back arrow leaves too', async () => {
    await execute('backstage.open');
    render(Backstage);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Back to the document' }));
    expect(backstage.open).toBe(false);
  });

  it('leaves Esc to whatever inside already used it', async () => {
    await execute('backstage.open', 'preferences');
    render(Backstage);
    await settle();
    const used = document.createElement('input');
    used.addEventListener('keydown', (e) => e.preventDefault());
    screen.getByRole('dialog', { name: 'File' }).append(used);
    key({ key: 'Escape' }, used);
    expect(backstage.open).toBe(true);
  });

  it('leaves Esc to a dialog opened over it, and closes again once that dialog is gone', async () => {
    await execute('backstage.open', 'preferences');
    render(Backstage);
    await settle();
    const leave = enterModal();
    key({ key: 'Escape' });
    await settle();
    expect(backstage.open).toBe(true);
    leave();
    key({ key: 'Escape' });
    await settle();
    expect(backstage.open).toBe(false);
  });

  it('slides with transform and opacity only, at the motion tokens, with the exit at 75 %', () => {
    const src = readFileSync('src/lib/shell/backstage/Backstage.svelte', 'utf8');
    const transitions = [...src.matchAll(/transition:([^;]+);/g)].map((m) => m[1]!);
    expect(transitions.length).toBe(2);
    for (const t of transitions) {
      expect(t).not.toContain('all');
      expect(t.match(/\b(transform|opacity)\b/g)?.length).toBe(2);
      expect(t).toMatch(/--motion-slow/);
    }
    expect(src).toContain('var(--ease-enter)');
    expect(src).toContain('var(--ease-exit)');
    expect(src).toContain('* 0.75');
  });
});

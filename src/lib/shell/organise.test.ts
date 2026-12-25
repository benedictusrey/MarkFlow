import { undo } from '@codemirror/commands';
import { clearMocks } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerAllBuiltins } from '../commands/builtin';
import { activeEditor } from '../editor/active';
import Editor from '../editor/Editor.svelte';
import { expandPart } from '../editor/quickParts';
import { documents } from '../state/documents.svelte';
import { settings } from '../state/settings.svelte';
import { ui } from '../state/ui.svelte';
import { moveEntry, sortEntries, workspace } from '../state/workspace.svelte';
import { mockBackend, settle } from './backstage/testSupport';
import DocTabs from './DocTabs.svelte';
import { relativePath } from './pathActions';
import QuickPartsPopup from './popups/QuickPartsPopup.svelte';
import Explorer from './sidebar/Explorer.svelte';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

const ROOT = 'C:\\w';
const loaded = (path: string) => ({ path, text: '# T\n', encoding: 'utf-8', bom: false, eol: 'lf', mixedEol: false, lossy: false, mtime: 1 });
let off: () => void;
beforeEach(() => {
  documents.reset();
  off = registerAllBuiltins();
  Object.assign(workspace, { root: null, nodes: {}, expanded: {}, selected: null, error: null, index: null });
  ui.inputBar = null;
});
afterEach(() => {
  cleanup();
  off();
  clearMocks();
});

function seed(extra: Record<string, (a: Record<string, unknown>) => unknown> = {}) {
  Object.assign(workspace, {
    root: ROOT,
    name: 'w',
    nodes: {
      [ROOT]: [
        { name: 'sub', path: `${ROOT}\\sub`, dir: true, modified: 1 },
        { name: 'a.md', path: `${ROOT}\\a.md`, dir: false, modified: 10 },
        { name: 'b.md', path: `${ROOT}\\b.md`, dir: false, modified: 20 },
      ],
    },
  });
  return mockBackend({
    workspace_list: () => [],
    workspace_index: () => ({ files: [`${ROOT}\\a.md`, `${ROOT}\\sub\\Alpha.md`, `${ROOT}\\b.md`], truncated: false }),
    workspace_move: (a) => `${a.folder}\\${String(a.path).split('\\').pop()}`,
    workspace_duplicate: () => `${ROOT}\\a copy.md`,
    doc_open: (a) => loaded(a.path as string),
    ...extra,
  });
}
const row = (n: string) => screen.getAllByRole('treeitem').find((r) => r.querySelector('.label')?.textContent === n)!;
const names = () => screen.getAllByRole('treeitem').map((r) => r.querySelector('.label')?.textContent);

describe('the tab menu', () => {
  it('opens on the tab, runs its actions, and Escape gives the focus back', async () => {
    mockBackend({ doc_open: (a) => loaded(a.path as string) });
    await documents.open('C:/a.md');
    await documents.open('C:/b.md');
    render(DocTabs);
    const tab = screen.getByRole('tab', { name: 'a.md' });
    await fireEvent.contextMenu(tab);
    await settle();
    await fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(document.activeElement).toBe(tab);
    await vi.waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await fireEvent.contextMenu(tab);
    await settle();
    expect((screen.getByRole('menuitem', { name: /Reopen closed/ }) as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Pin tab' }));
    await settle();
    expect(screen.getByRole('button', { name: 'Unpin a.md' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close a.md' })).toBeNull();
  });
});

describe('files in the Explorer', () => {
  it('sorts by name or by newest, folders first', async () => {
    const e = [{ name: 'b', path: 'b', dir: false, modified: 1 }, { name: 'a', path: 'a', dir: false, modified: 2 }, { name: 'z', path: 'z', dir: true, modified: 0 }];
    expect(sortEntries(e).map((x) => x.name)).toEqual(['z', 'a', 'b']);
    seed();
    render(Explorer);
    await fireEvent.click(screen.getByRole('button', { name: 'Newest files first' }));
    await settle();
    expect(names()).toEqual(['sub', 'b.md', 'a.md']);
  });

  it('the filter finds files in every folder', async () => {
    seed();
    render(Explorer);
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'al' } });
    await settle();
    expect(names()).toEqual(['Alpha.md']);
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
    await settle();
    expect(screen.getByText('No file has that in its name.')).toBeTruthy();
  });

  it('cut and paste moves, and the open tab, the favourite and the goal follow', async () => {
    const calls = seed();
    await documents.open(`${ROOT}\\a.md`);
    settings.explorer.favourites = [`${ROOT}\\a.md`];
    settings.writing.goals = { [`${ROOT}\\a.md`]: 300 };
    render(Explorer);
    row('a.md').focus();
    await fireEvent.keyDown(row('a.md'), { key: 'x', ctrlKey: true });
    await fireEvent.focus(row('sub'));
    await fireEvent.keyDown(row('sub'), { key: 'v', ctrlKey: true });
    await settle();
    expect(calls.of('workspace_move')).toEqual([{ path: `${ROOT}\\a.md`, folder: `${ROOT}\\sub` }]);
    expect(documents.active.path).toBe(`${ROOT}\\sub\\a.md`);
    expect(calls.of('settings_set').at(-1)).toEqual({ patch: { explorer: { favourites: [`${ROOT}\\sub\\a.md`] }, writing: { goals: { [`${ROOT}\\a.md`]: null, [`${ROOT}\\sub\\a.md`]: 300 } } } });
  });

  it('dragging onto a folder moves; a folder is never dropped into itself', async () => {
    const calls = seed();
    render(Explorer);
    let under: Element = row('sub');
    document.elementFromPoint = () => under;
    const drag = async (from: HTMLElement) => {
      await fireEvent.pointerDown(from, { button: 0, clientX: 0, clientY: 0 });
      await fireEvent.pointerMove(window, { clientX: 20, clientY: 20 });
      await fireEvent.pointerUp(window);
      await fireEvent.click(from);
      await settle();
    };
    await drag(row('sub'));
    expect(calls.of('workspace_move')).toHaveLength(0);
    under = row('b.md');
    await drag(row('a.md'));
    expect(calls.of('workspace_move')).toHaveLength(0);
    under = row('sub');
    await drag(row('a.md'));
    expect(calls.of('workspace_move')).toEqual([{ path: `${ROOT}\\a.md`, folder: `${ROOT}\\sub` }]);
    // The click that ends a drag opens nothing.
    expect(calls.of('doc_open')).toHaveLength(0);
  });

  it('a move that is refused says why and changes nothing', async () => {
    seed({ workspace_move: () => { throw { kind: 'Exists' }; } });
    expect(await moveEntry(`${ROOT}\\a.md`, `${ROOT}\\sub`)).toBe(false);
    expect(workspace.error).toContain('already there');
  });

  it('favourites open and can be removed', async () => {
    const calls = seed();
    settings.explorer.favourites = [`${ROOT}\\b.md`, 'D:\\other\\x.md'];
    render(Explorer);
    const list = screen.getByRole('list', { name: 'Favourites' });
    expect(list.querySelectorAll('li')).toHaveLength(1);
    await fireEvent.click(list.querySelector('.favourite')!);
    await settle();
    expect(calls.of('doc_open')).toEqual([{ path: `${ROOT}\\b.md` }]);
    await fireEvent.click(screen.getByRole('button', { name: 'Remove b.md from favourites' }));
    await settle();
    expect(settings.explorer.favourites).toEqual(['D:\\other\\x.md']);
  });

  it('knows the path from the open folder', () => {
    expect(relativePath('C:\\W\\sub\\a.md', ROOT)).toBe('sub/a.md');
    expect(relativePath('C:\\w2\\a.md', ROOT)).toBeNull();
    expect(relativePath('C:\\a.md', null)).toBeNull();
  });
});

describe('Quick Parts', () => {
  it('fills in the known fields and leaves other braces alone', () => {
    const now = new Date(2026, 0, 2, 9, 5);
    const out = expandPart('{title}: {date} {other} {', now, 'Plan $& 1');
    expect(out).toMatch(/^Plan \$& 1: .*2026.* \{other\} \{$/);
  });

  it('inserts in one undo step, and saves the selection under a name', async () => {
    const calls = mockBackend();
    settings.writing.quickParts = [{ name: 'Hi', text: 'Dear {title}' }];
    documents.setText(documents.active.id, 'abc');
    render(Editor);
    await settle();
    const view = activeEditor()!.view;
    render(QuickPartsPopup, { done: () => {} });
    expect((screen.getByRole('button', { name: 'Save selection as a Quick Part' }) as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.click(screen.getByRole('button', { name: 'Hi' }));
    expect(view.state.doc.toString()).toBe('Dear Untitledabc');
    undo(view);
    expect(view.state.doc.toString()).toBe('abc');
    view.dispatch({ selection: { anchor: 0, head: 3 } });
    render(QuickPartsPopup, { done: () => {} });
    await fireEvent.click(screen.getAllByRole('button', { name: 'Save selection as a Quick Part' }).at(-1)!);
    await ui.inputBar!.submit({ name: ' Mine ' });
    await settle();
    expect(calls.of('settings_set').at(-1)).toEqual({ patch: { writing: { quickParts: [{ name: 'Hi', text: 'Dear {title}' }, { name: 'Mine', text: 'abc' }] } } });
  });
});

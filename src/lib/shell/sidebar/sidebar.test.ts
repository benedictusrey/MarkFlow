import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { clearMocks } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerAllBuiltins } from '../../commands/builtin';
import { execute } from '../../commands/registry';
import Editor from '../../editor/Editor.svelte';
import { documents } from '../../state/documents.svelte';
import { resetSearch, search } from '../../state/search.svelte';
import { settings } from '../../state/settings.svelte';
import { showPanel, sidebar } from '../../state/sidebar.svelte';
import { workspace } from '../../state/workspace.svelte';
import { mockBackend, settle } from '../backstage/testSupport';
import Explorer from './Explorer.svelte';
import Outline from './Outline.svelte';
import SearchPanel from './SearchPanel.svelte';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let off: () => void;
beforeEach(() => {
  documents.reset();
  off = registerAllBuiltins();
  workspace.root = null;
  workspace.nodes = {};
  workspace.expanded = {};
  workspace.selected = null;
  workspace.error = null;
  resetSearch();
  search.query = '';
});
afterEach(() => {
  cleanup();
  off();
  clearMocks();
});

const loaded = (path: string, text = '# T\n') => ({ path, text, encoding: 'utf-8', bom: false, eol: 'lf', mixedEol: false, lossy: false, mtime: 1 });
const ROOT = 'C:\\w';

function seedTree(extra: Record<string, (a: Record<string, unknown>) => unknown> = {}) {
  workspace.root = ROOT;
  workspace.name = 'w';
  workspace.nodes = {
    [ROOT]: [
      { name: 'sub', path: `${ROOT}\\sub`, dir: true },
      { name: 'a.md', path: `${ROOT}\\a.md`, dir: false },
      { name: 'b.md', path: `${ROOT}\\b.md`, dir: false },
    ],
  };
  return mockBackend({
    workspace_list: () => [{ name: 'c.md', path: `${ROOT}\\sub\\c.md`, dir: false }],
    doc_open: (a) => loaded(a.path as string),
    recent_add: () => null,
    ...extra,
  });
}
const items = () => screen.getAllByRole('treeitem');
const names = () => items().map((i) => i.querySelector('.label')?.textContent);

describe('Explorer', () => {
  it('shows the folder as a tree and expands a folder on the arrow key', async () => {
    seedTree();
    render(Explorer);
    await settle();
    expect(names()).toEqual(['sub', 'a.md', 'b.md']);
    expect(items()[0]!.getAttribute('aria-expanded')).toBe('false');
    items()[0]!.focus();
    await fireEvent.keyDown(items()[0]!, { key: 'ArrowRight' });
    await settle();
    expect(names()).toEqual(['sub', 'c.md', 'a.md', 'b.md']);
    expect(items()[1]!.getAttribute('aria-level')).toBe('2');
    await fireEvent.keyDown(items()[1]!, { key: 'ArrowLeft' });
    await settle();
    expect(document.activeElement).toBe(items()[0]);
    await fireEvent.keyDown(items()[0]!, { key: 'End' });
    await settle();
    expect(document.activeElement?.textContent).toContain('b.md');
  });

  it('Enter opens a file in a tab', async () => {
    seedTree();
    render(Explorer);
    await settle();
    items()[1]!.focus();
    await fireEvent.keyDown(items()[1]!, { key: 'Enter' });
    await settle();
    expect(documents.active.path).toBe(`${ROOT}\\a.md`);
  });

  it('F2 renames inline and the open tab follows', async () => {
    const calls = seedTree({ workspace_rename: () => `${ROOT}\\z.md` });
    await documents.open(`${ROOT}\\a.md`);
    render(Explorer);
    await settle();
    items()[1]!.focus();
    await fireEvent.keyDown(items()[1]!, { key: 'F2' });
    await settle();
    const input = screen.getByRole('textbox', { name: 'New name' }) as HTMLInputElement;
    expect(input.value).toBe('a.md');
    await fireEvent.input(input, { target: { value: 'z.md' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(calls.of('workspace_rename')).toEqual([{ path: `${ROOT}\\a.md`, newName: 'z.md' }]);
    expect(documents.active.name).toBe('z.md');
  });

  it('Escape leaves a rename as it was', async () => {
    const calls = seedTree();
    render(Explorer);
    await settle();
    items()[1]!.focus();
    await fireEvent.keyDown(items()[1]!, { key: 'F2' });
    await settle();
    await fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    await settle();
    expect(calls.of('workspace_rename')).toHaveLength(0);
    expect(names()).toEqual(['sub', 'a.md', 'b.md']);
  });

  it('a new file is named inline, gets .md and opens', async () => {
    const calls = seedTree({ workspace_create: (a) => `${ROOT}\\${a.name as string}` });
    render(Explorer);
    await settle();
    await execute('explorer.newFile');
    await settle();
    const input = screen.getByRole('textbox', { name: 'Name of the new file' }) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'ideas' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(calls.of('workspace_create')).toEqual([{ parent: ROOT, name: 'ideas.md', kind: 'file' }]);
    expect(documents.active.path).toBe(`${ROOT}\\ideas.md`);
  });

  it('shows the reason when a name is refused and keeps the field', async () => {
    seedTree({
      workspace_create: () => {
        throw { kind: 'Exists', message: '' };
      },
    });
    render(Explorer);
    await settle();
    await execute('explorer.newFolder');
    await settle();
    const input = screen.getByRole('textbox') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'sub' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(screen.getByRole('alert').textContent).toContain('already there');
    expect(screen.getByRole('textbox')).toBeTruthy();
  });

  it('Delete asks once, then moves the file to the Recycle Bin and the open tab stays as unsaved', async () => {
    const calls = seedTree({ workspace_delete: () => null, workspace_list: () => [] });
    await documents.open(`${ROOT}\\a.md`);
    render(Explorer);
    await settle();
    items()[1]!.focus();
    await fireEvent.keyDown(items()[1]!, { key: 'Delete' });
    await settle();
    expect(screen.getByRole('alertdialog').textContent).toContain('Move a.md to the Recycle Bin?');
    expect(calls.of('workspace_delete')).toHaveLength(0);
    await fireEvent.click(screen.getByRole('button', { name: 'Move to Recycle Bin' }));
    await settle();
    expect(calls.of('workspace_delete')).toEqual([{ path: `${ROOT}\\a.md` }]);
    expect(documents.active.missing).toBe(true);
    expect(documents.bar?.message).toContain('was deleted or moved');
  });

  it('Escape cancels the question and deletes nothing', async () => {
    const calls = seedTree({ workspace_delete: () => null });
    render(Explorer);
    await settle();
    items()[1]!.focus();
    await fireEvent.keyDown(items()[1]!, { key: 'Delete' });
    await settle();
    await fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    await settle();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(calls.of('workspace_delete')).toHaveLength(0);
  });

  it('with no folder it offers Open folder', async () => {
    mockBackend();
    render(Explorer);
    await settle();
    expect(screen.getByRole('button', { name: 'Open folder…' })).toBeTruthy();
  });
});

const DOC = '# Top\n\nintro\n\n## A\n\na body\n\n### A1\n\nsub\n\n## B\n\nb body\n\n### B1\n\nb sub\n\n## C\n\nc body\n';
const view = (): EditorView => EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-editor')!)!;

describe('Explorer focus request', () => {
  it('a request made before the panel mounted still puts the keys in the tree', async () => {
    seedTree();
    showPanel('explorer');
    render(Explorer);
    await settle();
    expect(document.activeElement?.getAttribute('role')).toBe('treeitem');
    expect(sidebar.pending).toBeNull();
  });
});

describe('Outline', () => {
  async function shown() {
    mockBackend();
    documents.setText(documents.active.id, DOC);
    render(Editor);
    await settle();
    const r = render(Outline);
    await settle();
    await new Promise((res) => setTimeout(res, 30));
    await settle();
    return r;
  }
  const labels = () => screen.getAllByRole('button').map((b) => b.querySelector('.text')?.textContent);

  it('a request made before the panel mounted still puts the keys in the list', async () => {
    mockBackend();
    documents.setText(documents.active.id, DOC);
    render(Editor);
    await settle();
    showPanel('outline');
    render(Outline);
    await settle();
    await new Promise((res) => setTimeout(res, 30));
    await settle();
    expect(document.activeElement?.classList.contains('item')).toBe(true);
  });

  it('lists the headings of the document on screen', async () => {
    await shown();
    expect(labels()).toEqual(['Top', 'A', 'A1', 'B', 'B1', 'C']);
  });

  it('click jumps to the heading and gives the editor the keys', async () => {
    await shown();
    await fireEvent.click(screen.getAllByRole('button')[3]!);
    expect(view().state.selection.main.head).toBe(DOC.indexOf('## B'));
    expect(view().hasFocus || document.activeElement === view().contentDOM).toBe(true);
  });

  it('Alt+Shift+Up moves the section above its neighbour, subsections included, as one undo step', async () => {
    await shown();
    const btn = screen.getAllByRole('button')[3]!;
    btn.focus();
    await fireEvent.keyDown(btn, { key: 'ArrowUp', altKey: true, shiftKey: true });
    await settle();
    expect(view().state.doc.toString()).toBe('# Top\n\nintro\n\n## B\n\nb body\n\n### B1\n\nb sub\n\n## A\n\na body\n\n### A1\n\nsub\n\n## C\n\nc body\n');
    expect(documents.active.text).toBe(view().state.doc.toString());
    undo(view());
    expect(view().state.doc.toString()).toBe(DOC);
    await new Promise((res) => setTimeout(res, 200));
    await settle();
    expect(labels()).toEqual(['Top', 'A', 'A1', 'B', 'B1', 'C']);
  });

  it('marks the section the caret is in, after the pause', async () => {
    await shown();
    view().dispatch({ selection: { anchor: DOC.indexOf('b sub') } });
    await new Promise((res) => setTimeout(res, 250));
    await settle();
    const current = document.querySelector('[aria-current="location"] .text')?.textContent;
    expect(current).toBe('B1');
  });

  it('follows typing after a pause, not on every key', async () => {
    await shown();
    view().dispatch({ changes: { from: DOC.length, insert: '\n## D\n' } });
    await settle();
    expect(labels()).not.toContain('D');
    await new Promise((res) => setTimeout(res, 250));
    await settle();
    expect(labels()).toContain('D');
  });

  it('says so when there are no headings', async () => {
    mockBackend();
    render(Editor);
    await settle();
    render(Outline);
    await settle();
    expect(screen.getByText('No headings yet. Start a line with # to add one.')).toBeTruthy();
  });
});

describe('Folder search', () => {
  const hit = (path: string, line: number, text: string, start: number, end: number) => ({ path, line, text, start, end });

  it('searches as you type, groups by file and opens the file at the line', async () => {
    const calls = seedTree({
      workspace_search: () => ({
        matches: [hit(`${ROOT}\\a.md`, 3, 'say hello there', 4, 9), hit(`${ROOT}\\a.md`, 7, 'hello', 0, 5), hit(`${ROOT}\\sub\\c.md`, 1, 'hello c', 0, 5)],
        truncated: false,
        cancelled: false,
      }),
      doc_open: (a) => loaded(a.path as string, 'l1\nl2\nl3\nl4\nl5\nl6\nl7\n'),
    });
    render(Editor);
    render(SearchPanel);
    await settle();
    const box = screen.getByRole('searchbox', { name: 'Search in folder' });
    await fireEvent.input(box, { target: { value: 'hello' } });
    await fireEvent.keyDown(box, { key: 'Enter' });
    await settle();
    expect(calls.of('workspace_search')).toEqual([{ query: 'hello', opts: { regex: false, matchCase: false } }]);
    expect(screen.getByRole('status').textContent).toBe('3 matches in 2 files');
    expect(screen.getAllByRole('region')).toHaveLength(2);
    expect(document.querySelector('mark')?.textContent).toBe('hello');
    await fireEvent.click(screen.getAllByRole('button').find((b) => b.textContent?.includes('say '))!);
    await new Promise((res) => setTimeout(res, 60));
    await settle();
    expect(documents.active.path).toBe(`${ROOT}\\a.md`);
    expect(view().state.doc.lineAt(view().state.selection.main.head).number).toBe(3);
  });

  it('the switches reach the backend and a new search replaces the old one', async () => {
    const calls = seedTree({ workspace_search: () => ({ matches: [], truncated: false, cancelled: false }) });
    render(SearchPanel);
    await settle();
    search.query = 'x';
    await fireEvent.click(screen.getByRole('button', { name: 'Match case' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Use regular expression' }));
    await settle();
    expect(calls.of('workspace_search').at(-1)).toEqual({ query: 'x', opts: { regex: true, matchCase: true } });
    expect(screen.getByRole('status').textContent).toBe('No matches.');
  });

  it('says calmly when the result cap was hit and when a pattern is invalid', async () => {
    let mode: 'cap' | 'bad' = 'cap';
    seedTree({
      workspace_search: () => {
        if (mode === 'bad') throw { kind: 'BadPattern', message: 'unclosed group' };
        return { matches: Array.from({ length: 1000 }, (_, i) => hit(`${ROOT}\\a.md`, i + 1, 'x', 0, 1)), truncated: true, cancelled: false };
      },
    });
    render(SearchPanel);
    await settle();
    const box = screen.getByRole('searchbox');
    await fireEvent.input(box, { target: { value: 'x' } });
    await fireEvent.keyDown(box, { key: 'Enter' });
    await settle();
    expect(screen.getByRole('status').textContent).toBe('Showing the first 1000 matches.');
    expect(screen.getByText('There are more matches. Narrow the search to see them.')).toBeTruthy();
    mode = 'bad';
    await fireEvent.keyDown(box, { key: 'Enter' });
    await settle();
    expect(screen.getByRole('alert').textContent).toBe("That regular expression isn't valid: unclosed group");
  });

  it('ignores the answer of a search that was replaced', async () => {
    let n = 0;
    seedTree({
      workspace_search: () => {
        n++;
        return n === 1 ? { matches: [hit(`${ROOT}\\a.md`, 1, 'old', 0, 3)], truncated: false, cancelled: true } : { matches: [hit(`${ROOT}\\b.md`, 1, 'new', 0, 3)], truncated: false, cancelled: false };
      },
    });
    render(SearchPanel);
    await settle();
    const box = screen.getByRole('searchbox');
    await fireEvent.input(box, { target: { value: 'q' } });
    await fireEvent.keyDown(box, { key: 'Enter' });
    await fireEvent.keyDown(box, { key: 'Enter' });
    await settle();
    expect(search.matches.map((m) => m.text)).toEqual(['new']);
  });
});

describe('commands', () => {
  it('open and close the panels, and the settings keep the choice', async () => {
    mockBackend();
    await execute('view.outline');
    expect(settings.ui.sidebar).toEqual({ open: true, panel: 'outline' });
    expect(sidebar.focusPanel).toBe('outline');
    await execute('view.outline');
    expect(settings.ui.sidebar.open).toBe(false);
    await execute('search.folder');
    expect(settings.ui.sidebar).toEqual({ open: true, panel: 'search' });
    expect(await execute('explorer.newFile')).toBe(false);
  });
});

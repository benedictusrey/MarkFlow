import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mockBackend, settle } from '../shell/backstage/testSupport';
import { documents } from './documents.svelte';
import { search } from './search.svelte';
import { closeFolder, createEntry, sortEntries, deleteEntry, openFolderAt, renameEntry, toggleFolder, workspace } from './workspace.svelte';
import { settings } from './settings.svelte';
import { hideSidebar, showPanel, togglePanel } from './sidebar.svelte';

const loaded = (path: string, text = '# T\n') => ({ path, text, encoding: 'utf-8', bom: false, eol: 'lf', mixedEol: false, lossy: false, mtime: 1 });

beforeEach(() => {
  documents.reset();
  workspace.root = null;
  workspace.nodes = {};
  workspace.expanded = {};
  workspace.selected = null;
});
afterEach(() => clearMocks());

describe('opening a folder', () => {
  it('lists the root, makes it the folder, opens the Explorer and remembers the folder', async () => {
    const calls = mockBackend({
      workspace_open: () => ({ root: 'C:\\w', name: 'w', entries: [{ name: 'a.md', path: 'C:\\w\\a.md', dir: false }] }),
      recent_add: () => null,
    });
    expect(await openFolderAt('C:\\w')).toBe(true);
    expect(workspace.root).toBe('C:\\w');
    expect(documents.folder).toBe('C:\\w');
    expect(workspace.nodes['C:\\w']).toHaveLength(1);
    expect(settings.ui.sidebar).toMatchObject({ open: true, panel: 'explorer' });
    await settle();
    expect(calls.of('recent_add')).toEqual([{ path: 'C:\\w', kind: 'folder' }]);
    expect(calls.of('settings_set')).toContainEqual({ patch: { ui: { sidebar: { open: true, panel: 'explorer' } } } });
  });

  it('a folder MarkFlow was not given says to choose it with Open folder', async () => {
    mockBackend({
      workspace_open: () => {
        throw { kind: 'PathNotGranted', message: 'MarkFlow has not been given access to that folder.' };
      },
    });
    expect(await openFolderAt('C:\\private')).toBe(false);
    expect(workspace.root).toBeNull();
    expect(documents.bar?.message).toBe("Couldn't open private: MarkFlow hasn't been given access to that folder. Choose it with Open folder.");
  });

  it('says what went wrong when the folder is gone', async () => {
    mockBackend({
      workspace_open: () => {
        throw { kind: 'NotFound', message: 'The file or folder no longer exists.' };
      },
    });
    expect(await openFolderAt('C:\\gone')).toBe(false);
    expect(workspace.root).toBeNull();
    expect(documents.bar?.message).toBe("Couldn't find gone: it may have been moved or deleted. Refresh the folder.");
  });

  it('fetches children only when a folder is expanded', async () => {
    const calls = mockBackend({
      workspace_open: () => ({ root: 'C:\\w', name: 'w', entries: [{ name: 'sub', path: 'C:\\w\\sub', dir: true }] }),
      workspace_list: () => [{ name: 'b.md', path: 'C:\\w\\sub\\b.md', dir: false }],
      recent_add: () => null,
    });
    await openFolderAt('C:\\w');
    expect(calls.of('workspace_list')).toHaveLength(0);
    await toggleFolder('C:\\w\\sub');
    expect(calls.of('workspace_list')).toEqual([{ dir: 'C:\\w\\sub' }]);
    expect(workspace.expanded['C:\\w\\sub']).toBe(true);
    await toggleFolder('C:\\w\\sub');
    expect(workspace.expanded['C:\\w\\sub']).toBeUndefined();
  });
});

describe('changing files from the Explorer', () => {
  async function withOpenDoc(path = 'C:\\w\\a.md') {
    const handlers: Record<string, (a: Record<string, unknown>) => unknown> = {
      workspace_open: () => ({ root: 'C:\\w', name: 'w', entries: [{ name: 'a.md', path: 'C:\\w\\a.md', dir: false }] }),
      workspace_list: () => [{ name: 'a.md', path: 'C:\\w\\a.md', dir: false }],
      doc_open: (a) => loaded(a.path as string),
      recent_add: () => null,
    };
    const calls = mockBackend(handlers);
    await openFolderAt('C:\\w');
    await documents.open(path);
    return { calls, handlers };
  }

  it('renaming an open file retitles its tab, keeps its text and points the document at the new path', async () => {
    const { handlers } = await withOpenDoc();
    handlers.workspace_rename = () => 'C:\\w\\renamed.md';
    documents.setText(documents.active.id, 'my unsaved words');
    const id = documents.active.id;
    expect(await renameEntry('C:\\w\\a.md', 'renamed.md')).toBe(true);
    const d = documents.list.find((x) => x.id === id)!;
    expect(d.path).toBe('C:\\w\\renamed.md');
    expect(d.name).toBe('renamed.md');
    expect(d.text).toBe('my unsaved words');
    expect(documents.list).toHaveLength(1);
  });

  it('renaming a folder moves every open document under it', async () => {
    const { handlers } = await withOpenDoc('C:\\w\\sub\\a.md');
    handlers.workspace_rename = () => 'C:\\w\\renamedsub';
    await renameEntry('C:\\w\\sub', 'renamedsub');
    expect(documents.active.path).toBe('C:\\w\\renamedsub\\a.md');
    expect(documents.active.name).toBe('a.md');
  });

  it('a refused rename keeps everything and says why', async () => {
    const { handlers } = await withOpenDoc();
    handlers.workspace_rename = () => {
      throw { kind: 'Exists', message: 'x' };
    };
    expect(await renameEntry('C:\\w\\a.md', 'b.md')).toBe(false);
    expect(documents.active.path).toBe('C:\\w\\a.md');
    expect(workspace.error).toBe("Couldn't use b.md: something with that name is already there. Pick another name.");
  });

  it('deleting an open file keeps its tab and text, marks it unsaved and shows a bar', async () => {
    const { handlers, calls } = await withOpenDoc();
    handlers.workspace_delete = () => null;
    handlers.workspace_list = () => [];
    documents.setText(documents.active.id, 'still here');
    expect(await deleteEntry('C:\\w\\a.md')).toBe(true);
    await settle();
    expect(calls.of('workspace_delete')).toEqual([{ path: 'C:\\w\\a.md' }]);
    expect(documents.list).toHaveLength(1);
    expect(documents.active.text).toBe('still here');
    expect(documents.isDirty(documents.active.id)).toBe(true);
    expect(documents.active.missing).toBe(true);
    expect(documents.bar).toMatchObject({ tone: 'warning', docId: documents.active.id });
    expect(documents.bar?.message).toContain('a.md was deleted or moved');
  });

  it('deleting a folder marks the documents inside it', async () => {
    const { handlers } = await withOpenDoc('C:\\w\\sub\\a.md');
    handlers.workspace_delete = () => null;
    handlers.workspace_list = () => [];
    await deleteEntry('C:\\w\\sub');
    expect(documents.active.missing).toBe(true);
  });

  it('a new file gets .md when it has no extension and opens in a tab', async () => {
    const { handlers, calls } = await withOpenDoc();
    handlers.workspace_create = (a) => `C:\\w\\${a.name as string}`;
    expect(await createEntry('C:\\w', 'ideas', 'file')).toBe(true);
    expect(calls.of('workspace_create')).toEqual([{ parent: 'C:\\w', name: 'ideas.md', kind: 'file' }]);
    expect(documents.active.path).toBe('C:\\w\\ideas.md');
    await createEntry('C:\\w', 'notes.txt', 'file');
    expect(calls.of('workspace_create')[1]).toMatchObject({ name: 'notes.txt' });
    await createEntry('C:\\w', 'drafts', 'folder');
    expect(calls.of('workspace_create')[2]).toMatchObject({ name: 'drafts', kind: 'folder' });
  });

  it('closing the folder forgets the tree but keeps the tabs', async () => {
    await withOpenDoc();
    await closeFolder();
    expect(workspace.root).toBeNull();
    expect(documents.folder).toBeNull();
    expect(documents.list).toHaveLength(1);
  });
});

describe('the sidebar settings', () => {
  it('opens a panel, toggles it shut and keeps the choice in the settings', async () => {
    const calls = mockBackend();
    showPanel('outline');
    expect(settings.ui.sidebar).toMatchObject({ open: true, panel: 'outline' });
    togglePanel('outline');
    expect(settings.ui.sidebar.open).toBe(false);
    togglePanel('search');
    expect(settings.ui.sidebar).toMatchObject({ open: true, panel: 'search' });
    togglePanel('explorer');
    expect(settings.ui.sidebar).toMatchObject({ open: true, panel: 'explorer' });
    hideSidebar();
    await settle();
    const last = calls.of('settings_set').at(-1) as { patch: { ui: { sidebar: unknown } } };
    expect(last.patch.ui.sidebar).toEqual({ open: false, panel: 'explorer' });
  });
});

describe('names and order', () => {
  it('sorts folders first, then names in natural order regardless of case', () => {
    const e = (name: string, dir = false) => ({ name, path: `C:\\w\\${name}`, dir });
    expect(sortEntries([e('note 10.md'), e('Note 2.md'), e('zeta', true), e('alpha', true), e('b.md')]).map((x) => x.name)).toEqual(['alpha', 'zeta', 'b.md', 'Note 2.md', 'note 10.md']);
  });

  it('adds .md unless the name already ends in a document extension, and refuses a hidden name', async () => {
    workspace.root = 'C:\\w';
    workspace.nodes = { 'C:\\w': [] };
    const calls = mockBackend({ workspace_create: (a) => `C:\\w\\${a.name}`, workspace_list: () => [], doc_open: (a) => loaded(a.path as string), recent_add: () => null });
    await createEntry('C:\\w', 'notes', 'file');
    await createEntry('C:\\w', 'todo.TXT', 'file');
    await createEntry('C:\\w', 'v1.2', 'file');
    expect(calls.of('workspace_create').map((c) => (c as { name: string }).name)).toEqual(['notes.md', 'todo.TXT', 'v1.2.md']);
    expect(await createEntry('C:\\w', '.secret', 'file')).toBe(false);
    expect(workspace.error).toContain('starts with a dot');
    expect(calls.of('workspace_create')).toHaveLength(3);
  });

  it('forgets the search when the folder changes or closes', async () => {
    search.query = 'needle';
    search.matches = [{ path: 'x', line: 1, text: 't', start: 0, end: 1 }];
    mockBackend({ workspace_close: () => null });
    await closeFolder();
    expect(search.query).toBe('');
    expect(search.matches).toEqual([]);
  });
});

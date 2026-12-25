import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMocks } from '@tauri-apps/api/mocks';
import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { registerAllBuiltins } from '../../../commands/builtin';
import { documents } from '../../../state/documents.svelte';
import { workspace } from '../../../state/workspace.svelte';
import Editor from '../../../editor/Editor.svelte';
import { backstage } from '../backstageState.svelte';
import { mockBackend, settle } from '../testSupport';
import AboutPage from './AboutPage.svelte';
import ExportPage from './ExportPage.svelte';
import HistoryPage from './HistoryPage.svelte';
import NewPage from './NewPage.svelte';
import OpenPage from './OpenPage.svelte';
import PrintPage from './PrintPage.svelte';
import PropertiesPage from './PropertiesPage.svelte';
import SavePage from './SavePage.svelte';
import { engineName } from '../diagnostics';

let offs: Array<() => void> = [];
beforeEach(() => {
  documents.reset();
  workspace.root = null;
  backstage.open = true;
  backstage.mounted = true;
  offs = [registerAllBuiltins()];
});
afterEach(() => {
  cleanup();
  offs.forEach((off) => off());
  clearMocks();
  backstage.open = false;
  backstage.mounted = false;
});

const view = (): EditorView => EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-editor')!)!;

describe('New page', () => {
  it('starts a blank document and steps aside', async () => {
    mockBackend({ templates_list: () => [] });
    documents.setText(documents.active.id, 'existing');
    render(NewPage);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: /Blank document/ }));
    expect(documents.list).toHaveLength(2);
    expect(documents.active.text).toBe('');
    expect(backstage.open).toBe(false);
  });

  it('lists the bundled templates, then yours, and a template opens as a new untitled document named after its heading', async () => {
    mockBackend({
      templates_list: () => [{ name: 'Weekly review', path: 'C:\\data\\templates\\Weekly review.md' }],
      doc_open: () => ({ path: 'C:\\data\\templates\\Weekly review.md', text: '# Weekly review\n\nWins\n', encoding: 'utf-8', bom: false, eol: 'lf', mixedEol: false, lossy: false, mtime: 1 }),
    });
    render(NewPage);
    // The bundled templates are fetched when the page opens.
    await screen.findByRole('button', { name: 'Slide outline' });
    await settle();
    const names = screen.getAllByRole('button').map((b) => (b.querySelector('span') ?? b).textContent?.trim());
    expect(names).toEqual(expect.arrayContaining(['Note', 'Meeting notes', 'README', 'Blog post', 'Changelog', 'Journal entry', 'Slide outline', 'Weekly review', 'Open templates folder']));
    expect(names.indexOf('Slide outline')).toBeLessThan(names.indexOf('Weekly review'));

    await fireEvent.click(screen.getByRole('button', { name: 'README' }));
    expect(documents.active.path).toBeNull();
    expect(documents.active.text).toContain('# Project name');
    expect(documents.active.name).toBe('Project name');
    expect(documents.isDirty(documents.active.id)).toBe(true);

    backstage.open = true;
    await fireEvent.click(screen.getByRole('button', { name: 'Weekly review' }));
    await settle();
    expect(documents.active.text).toBe('# Weekly review\n\nWins\n');
  });

  it('opens the templates folder through the backend, which knows only that folder', async () => {
    const calls = mockBackend({ templates_list: () => [] });
    render(NewPage);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Open templates folder' }));
    expect(calls.of('templates_open_folder')).toHaveLength(1);
    expect(JSON.stringify(calls.of('templates_open_folder'))).not.toContain('path');
  });
});

describe('Open page', () => {
  const entry = (path: string, pinned = false, lastOpened = 1) => ({ path, pinned, lastOpened, exists: true });

  /** The backend's recent list: pinned first, then newest. */
  function recentBackend() {
    let files = [entry('C:\\docs\\old.md', false, 1), entry('C:\\docs\\new.md', false, 2)];
    const sorted = () => [...files].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastOpened - a.lastOpened);
    return mockBackend({
      recent_list: () => ({ files: sorted(), folders: [{ path: 'C:\\docs', pinned: false, lastOpened: 1, exists: true }] }),
      recent_pin: (a) => void (files = files.map((f) => (f.path === a.path ? { ...f, pinned: a.pinned as boolean } : f))),
      recent_remove: (a) => void (files = files.filter((f) => f.path !== a.path)),
    });
  }
  const rowNames = () => within(screen.getByRole('list', { name: 'Recent files' })).getAllByRole('listitem').map((li) => li.querySelector('.name')?.textContent?.replace(/Pinned|Missing/, '').trim());

  it('lists recent files newest first, with the folder shown under the name', async () => {
    recentBackend();
    render(OpenPage);
    await settle();
    expect(rowNames()).toEqual(['new.md', 'old.md']);
    expect(screen.getAllByText('C:\\docs').length).toBeGreaterThan(0);
  });

  it('pinning moves a file to the top; unpinning puts it back', async () => {
    recentBackend();
    render(OpenPage);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Pin old.md to the top' }));
    await settle();
    expect(rowNames()).toEqual(['old.md', 'new.md']);
    expect(screen.getByRole('button', { name: 'Unpin old.md' }).getAttribute('aria-pressed')).toBe('true');
    await fireEvent.click(screen.getByRole('button', { name: 'Unpin old.md' }));
    await settle();
    expect(rowNames()).toEqual(['new.md', 'old.md']);
  });

  it('removes a file from the list without touching the file, and filters by what is typed', async () => {
    const calls = recentBackend();
    render(OpenPage);
    await settle();
    await fireEvent.input(screen.getByRole('searchbox', { name: 'Filter recent files' }), { target: { value: 'OLD' } });
    expect(rowNames()).toEqual(['old.md']);
    await fireEvent.input(screen.getByRole('searchbox', { name: 'Filter recent files' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No recent file matches that.')).toBeTruthy();
    await fireEvent.input(screen.getByRole('searchbox', { name: 'Filter recent files' }), { target: { value: '' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Remove old.md from the list' }));
    await settle();
    expect(rowNames()).toEqual(['new.md']);
    expect(calls.of('recent_remove')).toEqual([{ path: 'C:\\docs\\old.md' }]);
  });

  it('Open folder picks a folder, opens it in the Explorer and steps aside', async () => {
    const calls = recentBackend();
    mockBackend({
      recent_list: () => ({ files: [], folders: [] }),
      dialog_open: () => ['C:\\docs'],
      workspace_open: () => ({ root: 'C:\\docs', name: 'docs', entries: [] }),
      recent_add: () => null,
    });
    void calls;
    render(OpenPage);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: /Open folder/ }));
    await settle();
    expect(workspace.root).toBe('C:\\docs');
    expect(documents.folder).toBe('C:\\docs');
    expect(backstage.open).toBe(false);
  });

  it('recent folders are buttons that open the folder', async () => {
    recentBackend();
    mockBackend({
      recent_list: () => ({ files: [], folders: [{ path: 'C:\\docs', pinned: false, lastOpened: 1, exists: true }] }),
      workspace_open: (a) => ({ root: a.dir, name: 'docs', entries: [] }),
      recent_add: () => null,
    });
    render(OpenPage);
    await settle();
    const folders = screen.getByRole('list', { name: 'Recent folders' });
    await fireEvent.click(within(folders).getByRole('button', { name: /C:\\docs/ }));
    await settle();
    expect(workspace.root).toBe('C:\\docs');
    expect(backstage.open).toBe(false);
  });

  it('a recent folder that is gone says so and the page stays', async () => {
    mockBackend({
      recent_list: () => ({ files: [], folders: [{ path: 'C:\\gone', pinned: false, lastOpened: 1, exists: false }] }),
      workspace_open: () => {
        throw { kind: 'NotFound', message: 'The file or folder no longer exists.' };
      },
    });
    render(OpenPage);
    await settle();
    await fireEvent.click(within(screen.getByRole('list', { name: 'Recent folders' })).getByRole('button'));
    await settle();
    expect(backstage.open).toBe(true);
    expect(documents.bar?.tone).toBe('error');
  });

  it('opens a recent file into a tab and steps aside', async () => {
    recentBackend();
    mockBackend({
      recent_list: () => ({ files: [entry('C:\\docs\\new.md')], folders: [] }),
      doc_open: () => ({ path: 'C:\\docs\\new.md', text: '# New\n', encoding: 'utf-8', bom: false, eol: 'lf', mixedEol: false, lossy: false, mtime: 1 }),
      recent_add: () => null,
    });
    render(OpenPage);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: /^new\.md/ }));
    await settle();
    expect(documents.active.path).toBe('C:\\docs\\new.md');
    expect(backstage.open).toBe(false);
  });
});

describe('Save page', () => {
  it('Save as asks where to save, writes the file and steps aside; a cancelled dialog leaves the page up', async () => {
    let answer: string | null = null;
    const calls = mockBackend({ dialog_save: () => answer, doc_save: () => ({ mtime: 5, size: 3 }), recent_add: () => null });
    documents.setText(documents.active.id, 'abc');
    render(SavePage);
    await fireEvent.click(screen.getByRole('button', { name: /Save as…/ }));
    await settle();
    expect(backstage.open).toBe(true);
    expect(calls.of('doc_save')).toHaveLength(0);
    answer = 'C:\\out\\abc.md';
    await fireEvent.click(screen.getByRole('button', { name: /Save as…/ }));
    await settle();
    expect(calls.of('doc_save')).toHaveLength(1);
    expect(documents.active.path).toBe('C:\\out\\abc.md');
    expect(backstage.open).toBe(false);
  });

  it('dims Revert to saved for a document with no file, and says why', () => {
    mockBackend();
    render(SavePage);
    const revert = screen.getByRole('button', { name: /Revert to saved/ }) as HTMLButtonElement;
    expect(revert.disabled).toBe(true);
    expect(revert.title).toContain('Save the document first');
  });
});

describe('Export and Print pages', () => {
  it('every export is live, with its options', () => {
    mockBackend();
    render(ExportPage);
    for (const name of [/Plain text/, /^HTML/, /^PDF/, /^Word/, /Copy as rich text/]) {
      const b = screen.getByRole('button', { name }) as HTMLButtonElement;
      expect(b.disabled, String(name)).toBe(false);
    }
    expect(screen.getByRole('radio', { name: /Current theme/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Clean/ })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /web images/i })).toBeTruthy();
  });

  it('Print shows the document on paper, puts its page size, margins and header in an @page rule, then prints', async () => {
    mockBackend({ render_markdown: () => ({ html: '<h1>Paper</h1><p>Words</p>', headings: [], hasMath: false, hasMermaid: false, frontMatter: null }) });
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(PrintPage);
    await settle();
    await settle();
    const sheet = document.querySelector('.mf-print-sheet')!;
    expect(sheet.textContent).toContain('Paper');
    const rule = () => document.getElementById('mf-print-page')?.textContent ?? '';
    expect(rule()).toMatch(/@page\s*\{[^}]*size:\s*(A4|letter)/);
    await fireEvent.change(screen.getByRole('combobox', { name: /Page size/ }), { target: { value: 'A4' } });
    await settle();
    expect(rule()).toContain('size: A4');
    await fireEvent.change(screen.getByRole('combobox', { name: /Page size/ }), { target: { value: 'Letter' } });
    await fireEvent.change(screen.getByRole('combobox', { name: /Margins/ }), { target: { value: 'wide' } });
    await settle();
    expect(rule()).toContain('size: letter');
    expect(rule().slice(rule().indexOf('@page'))).toContain('margin: 30mm');
    expect(rule()).not.toContain('@top-center');
    await fireEvent.click(screen.getByRole('checkbox', { name: /Header and footer/ }));
    await settle();
    expect(rule()).toContain('@top-center');
    expect(rule()).toContain('counter(page)');
    await fireEvent.click(screen.getByRole('button', { name: /^Print/ }));
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
    cleanup();
    expect(document.getElementById('mf-print-page')).toBeNull();
  });
});

describe('Properties page', () => {
  const shows = (label: string) => screen.getByText(label).nextElementSibling?.textContent;

  it('shows the file, its encoding and line endings, and the counts', async () => {
    mockBackend({ doc_info: () => ({ size: 2048, created: Date.UTC(2024, 0, 2), modified: Date.UTC(2024, 5, 3) }), recent_add: () => null });
    const id = documents.newUntitled();
    documents.setText(id, 'one two three four five');
    Object.assign(documents.active, { path: 'C:\\docs\\a.md', name: 'a.md', encoding: 'utf-8', bom: true, eol: 'crlf' });
    render(PropertiesPage);
    await settle();
    expect(shows('Location')).toBe('C:\\docs\\a.md');
    expect(shows('Size')).toBe('2.0 KB');
    expect(shows('Encoding')).toBe('UTF-8 with BOM');
    expect(shows('Line endings')).toBe('CRLF');
    expect(shows('Words')).toBe('5');
    expect(shows('Characters')).toBe('23');
    expect(shows('Reading time')).toBe('Under 1 min');
  });

  it('says a new document is not saved yet', () => {
    mockBackend();
    render(PropertiesPage);
    expect(shows('Location')).toBe('Not saved yet');
  });

  it('edits front matter as rows: one change writes the YAML back, marks the document edited, and one Undo undoes it', async () => {
    mockBackend();
    documents.setText(documents.active.id, '---\ntitle: One\ndraft: true\n---\n\nBody\n');
    documents.list[0]!.savedText = documents.active.text;
    render(Editor);
    render(PropertiesPage);
    await settle();
    expect(documents.isDirty(documents.active.id)).toBe(false);

    const value = screen.getByRole('textbox', { name: 'Value of title' }) as HTMLInputElement;
    await fireEvent.input(value, { target: { value: 'Two: the sequel' } });
    await fireEvent.change(value);
    await settle();
    expect(documents.active.text).toBe('---\ntitle: "Two: the sequel"\ndraft: true\n---\n\nBody\n');
    expect(documents.isDirty(documents.active.id)).toBe(true);
    expect(view().state.doc.toString()).toBe(documents.active.text);
    expect(undo(view())).toBe(true);
    expect(view().state.doc.toString()).toBe('---\ntitle: One\ndraft: true\n---\n\nBody\n');
  });

  it('writes a pending value edit when Esc is pressed, and when the page goes away', async () => {
    mockBackend();
    documents.setText(documents.active.id, '---\ntitle: One\ndraft: true\n---\nBody\n');
    const { unmount } = render(PropertiesPage);
    await settle();
    const title = screen.getByRole('textbox', { name: 'Value of title' }) as HTMLInputElement;
    await fireEvent.input(title, { target: { value: 'Two' } });
    await fireEvent.keyDown(title, { key: 'Escape' });
    expect(documents.active.text).toContain('title: Two');
    await fireEvent.input(screen.getByRole('textbox', { name: 'Value of draft' }), { target: { value: 'false' } });
    expect(documents.active.text).toContain('draft: true');
    unmount();
    expect(documents.active.text).toBe('---\ntitle: Two\ndraft: false\n---\nBody\n');
  });

  it('writes a pending edit to the document it was typed in, even when another is active at unmount', async () => {
    mockBackend();
    const first = documents.active.id;
    documents.setText(first, '---\ntitle: One\n---\nBody\n');
    const { unmount } = render(PropertiesPage);
    await settle();
    await fireEvent.input(screen.getByRole('textbox', { name: 'Value of title' }), { target: { value: 'Typed' } });
    const second = documents.newUntitled();
    documents.setText(second, '---\ntitle: Other\n---\nBody\n');
    expect(documents.active.id).toBe(second);
    unmount();
    expect(documents.list.find((d) => d.id === first)!.text).toBe('---\ntitle: Typed\n---\nBody\n');
    expect(documents.list.find((d) => d.id === second)!.text).toBe('---\ntitle: Other\n---\nBody\n');
  });

  it('switching documents before the pause: the typed value goes to its own document, the other one is untouched, and the editor is not asked', async () => {
    vi.useFakeTimers();
    try {
      mockBackend();
      const first = documents.active.id;
      documents.setText(first, '---\ntitle: One\n---\nBody\n');
      let flushes = 0;
      documents.beforeRead = () => void flushes++;
      const { unmount } = render(PropertiesPage);
      await fireEvent.input(screen.getByRole('textbox', { name: 'Value of title' }), { target: { value: 'Typed' } });
      const second = documents.newUntitled();
      documents.setText(second, 'second doc\n');
      vi.advanceTimersByTime(500);
      expect(documents.list.find((d) => d.id === first)!.text).toBe('---\ntitle: Typed\n---\nBody\n');
      expect(documents.list.find((d) => d.id === second)!.text).toBe('second doc\n');
      expect(flushes).toBe(0);
      unmount();
      expect(documents.list.find((d) => d.id === second)!.text).toBe('second doc\n');
    } finally {
      documents.beforeRead = null;
      vi.useRealTimers();
    }
  });

  it('writes a typed value after a short pause', async () => {
    vi.useFakeTimers();
    try {
      mockBackend();
      documents.setText(documents.active.id, '---\ntitle: One\n---\nBody\n');
      render(PropertiesPage);
      await fireEvent.input(screen.getByRole('textbox', { name: 'Value of title' }), { target: { value: 'Three' } });
      vi.advanceTimersByTime(500);
      expect(documents.active.text).toBe('---\ntitle: Three\n---\nBody\n');
    } finally {
      vi.useRealTimers();
    }
  });

  it('adds and removes properties, each as one change', async () => {
    mockBackend();
    documents.setText(documents.active.id, '---\ntitle: One\n---\nBody\n');
    render(PropertiesPage);
    await settle();
    await fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'tags' } });
    await fireEvent.input(screen.getByRole('textbox', { name: 'Value' }), { target: { value: 'a' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Add property' }));
    await settle();
    expect(documents.active.text).toBe('---\ntitle: One\ntags: a\n---\nBody\n');
    await fireEvent.click(screen.getByRole('button', { name: 'Remove title' }));
    await settle();
    expect(documents.active.text).toBe('---\ntags: a\n---\nBody\n');
  });

  it('refuses a name that is already used, and one that is not a plain key', async () => {
    mockBackend();
    documents.setText(documents.active.id, '---\ntitle: One\n---\nBody\n');
    render(PropertiesPage);
    await fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'title' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Add property' }));
    expect(screen.getByRole('alert').textContent).toContain('title is already a property');
    await fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), { target: { value: '#bad' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Add property' }));
    expect(screen.getByRole('alert').textContent).toContain('letters, numbers');
    expect(documents.active.text).toBe('---\ntitle: One\n---\nBody\n');
  });

  it('shows nested front matter as written, read-only, with a note', async () => {
    mockBackend();
    const text = '---\ntags:\n  - a\n  - b\n---\nBody\n';
    documents.setText(documents.active.id, text);
    render(PropertiesPage);
    expect(screen.getByText(/nested values or lists/)).toBeTruthy();
    expect(document.querySelector('pre.raw')?.textContent).toContain('- a');
    expect(screen.queryByRole('button', { name: 'Add property' })).toBeNull();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(documents.active.text).toBe(text);
  });
});

describe('History page', () => {
  const entries = [
    { id: 'h2', savedAt: Date.UTC(2024, 5, 2), size: 2300 },
    { id: 'h1', savedAt: Date.UTC(2024, 5, 1), size: 1000 },
  ];
  const backend = () =>
    mockBackend({
      history_list: () => entries,
      history_read: (a) => ({ id: a.id, savedAt: entries[1]!.savedAt, size: 9, text: 'saved text\n' }),
      diff_lines: () => [
        { kind: 'del', text: 'saved text' },
        { kind: 'add', text: 'current text' },
      ],
    });
  const saved = () => {
    Object.assign(documents.active, { path: 'C:\\docs\\a.md', name: 'a.md' });
    documents.setText(documents.active.id, 'current text\n');
    documents.active.savedText = 'current text\n';
  };

  it('lists the snapshots newest first, with size, and compares one with the current text', async () => {
    backend();
    saved();
    render(HistoryPage);
    await settle();
    const list = screen.getByRole('list', { name: 'Saved versions' });
    const items = within(list).getAllByRole('button');
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain('2.2 KB');
    expect(items[1]!.textContent).toContain('1000 B');
    await fireEvent.click(items[1]!);
    await settle();
    expect(screen.getByRole('group', { name: 'Changes since this version' }).textContent).toContain('saved text');
  });

  it('Restore replaces the text as one undo step, marks the document edited, and writes nothing to disk', async () => {
    const calls = backend();
    saved();
    render(Editor);
    render(HistoryPage);
    await settle();
    await fireEvent.click(within(screen.getByRole('list', { name: 'Saved versions' })).getAllByRole('button')[1]!);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Restore this version' }));
    await settle();
    expect(documents.active.text).toBe('saved text\n');
    expect(documents.isDirty(documents.active.id)).toBe(true);
    expect(view().state.doc.toString()).toBe('saved text\n');
    expect(undo(view())).toBe(true);
    expect(view().state.doc.toString()).toBe('current text\n');
    expect(calls.of('doc_save')).toHaveLength(0);
    expect(backstage.open).toBe(false);
  });

  it('says what to do for a document that was never saved, and when there are no versions yet', async () => {
    mockBackend({ history_list: () => [] });
    render(HistoryPage);
    expect(screen.getByText(/Save the document first/)).toBeTruthy();
    cleanup();
    saved();
    render(HistoryPage);
    await settle();
    expect(screen.getByText(/No earlier versions yet/)).toBeTruthy();
  });
});

describe('About page', () => {
  const backend = () =>
    mockBackend({
      about_info: () => ({ webview: '126.0.2592.87', os: 'Windows 11 23H2 (build 22631.3593)' }),
      'plugin:clipboard-manager|write_text': () => null,
    });

  it('shows the version from the app, the build, the channel, the engine and the system', async () => {
    backend();
    render(AboutPage);
    await settle();
    expect(screen.getByText('MarkFlow')).toBeTruthy();
    expect(document.querySelector('[data-about="version"]')?.textContent).toBe('0.1.0');
    expect(document.querySelector('[data-about="build"]')?.textContent).toMatch(/^[0-9a-f]{4,}$|^dev$/);
    expect(screen.getByText('Stable')).toBeTruthy();
    expect(screen.getByText('126.0.2592.87')).toBeTruthy();
    expect(screen.getByText('Windows 11 23H2 (build 22631.3593)')).toBeTruthy();
  });

  it('credits Benedictus RH and opens the GitHub profile in the browser', async () => {
    const calls = backend();
    render(AboutPage);
    await settle();
    const link = screen.getByRole('link', { name: 'Benedictus RH' });
    expect(link.getAttribute('href')).toBe('https://github.com/benedictusrey');
    expect(screen.getByText('Made by')).toBeTruthy();
    await fireEvent.click(link);
    expect(calls.of('open_external')).toEqual([{ url: 'https://github.com/benedictusrey' }]);
  });

  it('Copy diagnostics puts the versions and a settings summary on the clipboard, without paths', async () => {
    const calls = backend();
    documents.setText(documents.active.id, 'secret words');
    Object.assign(documents.active, { path: 'C:\\Users\\someone\\secret.md' });
    render(AboutPage);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: /Copy diagnostics/ }));
    await settle();
    const { text } = (calls.of('plugin:clipboard-manager|write_text') as Array<{ text: string }>)[0]!;
    expect(text).toContain('MarkFlow 0.1.0 (stable, build ');
    expect(text).toContain('WebKit 126.0.2592.87');
    expect(engineName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150.0 Safari/537.36 Edg/150.0')).toBe('WebView2');
    expect(engineName('Mozilla/5.0 (X11; Linux x86_64) markflow-linux/1.1.0 Chrome/150.0 Electron/45.8.2 Safari/537.36')).toBe('Chromium');
    expect(text).toContain('Windows 11 23H2 (build 22631.3593)');
    expect(text).toContain('Theme: dusk');
    expect(text).toContain('remote images on');
    expect(text).not.toMatch(/[A-Z]:\\|secret/);
    expect(screen.getByRole('status').textContent).toBe('Copied to the clipboard.');
  });

  it('shows the third-party licences generated at build, collapsed, and links nowhere', async () => {
    backend();
    render(AboutPage);
    const licences = screen.getByRole('button', { name: /Third-party licences/ }) as HTMLButtonElement;
    expect(licences.disabled).toBe(false);
    await fireEvent.click(licences);
    expect(await screen.findByRole('heading', { name: 'Third-party licences' })).toBeTruthy();
    // A checkout that has been built lists packages; one that has not says the list is made at build.
    await screen.findByText(/packages, under \d+ licence texts|made when MarkFlow is built/);
    expect(document.querySelector('details[open]')).toBeNull();
    expect(document.querySelector('section.licences a[href]')).toBeNull();
  });
});

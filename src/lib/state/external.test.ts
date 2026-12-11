import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { documents } from './documents.svelte';

let disk: Record<string, { text: string; mtime: number }>;
let saves: Array<{ path: string; text: string }>;
let diffs: Array<{ old: string; new: string }>;

beforeEach(() => {
  disk = {};
  saves = [];
  diffs = [];
  mockIPC((cmd, args) => {
    const a = args as Record<string, any>;
    switch (cmd) {
      case 'doc_open': {
        const f = disk[a.path];
        if (!f) throw { kind: 'NotFound', message: 'The file or folder no longer exists.' };
        return { path: a.path, text: f.text, encoding: 'utf-8', bom: false, eol: 'lf', mixedEol: false, lossy: false, mtime: f.mtime };
      }
      case 'doc_save':
        saves.push({ path: a.path, text: a.text });
        disk[a.path] = { text: a.text, mtime: 9000 };
        return { mtime: 9000, size: a.text.length };
      case 'diff_lines':
        diffs.push({ old: a.old, new: a.new });
        return [
          { kind: 'del', text: 'mine' },
          { kind: 'add', text: 'disk' },
        ];
      case 'recent_add':
      case 'watch_set':
      case 'recovery_push':
        return null;
      default:
        throw new Error('unexpected command ' + cmd);
    }
  });
  documents.reset();
});

afterEach(() => {
  vi.useRealTimers();
  clearMocks();
});

async function openFile(path: string, text: string, mtime = 1000): Promise<string> {
  disk[path] = { text, mtime };
  return (await documents.open(path))!;
}
const doc = (id: string) => documents.list.find((d) => d.id === id)!;

describe('external change to a clean document', () => {
  it('reloads silently and shows a bar that dismisses itself after 4 s', async () => {
    const id = await openFile('C:/n/a.md', 'one');
    disk['C:/n/a.md'] = { text: 'two', mtime: 5000 };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await documents.handleExternal('C:/n/a.md', 'modified');
    expect(doc(id)).toMatchObject({ text: 'two', savedText: 'two', mtime: 5000 });
    expect(documents.isDirty(id)).toBe(false);
    expect(documents.bar).toMatchObject({ tone: 'info', message: 'Reloaded a.md from disk' });
    vi.advanceTimersByTime(3900);
    expect(documents.bar).not.toBeNull();
    vi.advanceTimersByTime(200);
    expect(documents.bar).toBeNull();
  });

  it('does not clear a newer bar when the auto-dismiss timer fires', async () => {
    const id = await openFile('C:/n/a.md', 'one');
    disk['C:/n/a.md'] = { text: 'two', mtime: 5000 };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await documents.handleExternal('C:/n/a.md', 'modified');
    documents.bar = { tone: 'error', message: 'something else', docId: id };
    vi.advanceTimersByTime(5000);
    expect(documents.bar?.message).toBe('something else');
  });

  it('only a timestamp change (same text) updates the mtime without any bar', async () => {
    const id = await openFile('C:/n/a.md', 'same');
    disk['C:/n/a.md'] = { text: 'same', mtime: 7000 };
    await documents.handleExternal('C:/n/a.md', 'modified');
    expect(doc(id).mtime).toBe(7000);
    expect(documents.bar).toBeNull();
  });

  it('ignores paths that are not open (matching is case-insensitive)', async () => {
    const id = await openFile('C:/n/a.md', 'one');
    disk['C:/n/a.md'] = { text: 'two', mtime: 5000 };
    await documents.handleExternal('C:/n/zzz.md', 'modified');
    expect(doc(id).text).toBe('one');
    await documents.handleExternal('c:\\N\\A.md', 'modified');
    expect(doc(id).text).toBe('two');
  });
});

describe('external change to a dirty document', () => {
  async function conflict() {
    const id = await openFile('C:/n/a.md', 'one');
    documents.setText(id, 'one, edited');
    disk['C:/n/a.md'] = { text: 'one, from disk', mtime: 5000 };
    await documents.handleExternal('C:/n/a.md', 'modified');
    return id;
  }

  it('raises the conflict bar and leaves the text alone', async () => {
    const id = await conflict();
    expect(doc(id).text).toBe('one, edited');
    expect(documents.bar).toMatchObject({ tone: 'warning', message: 'a.md changed on disk.', conflictDocId: id });
  });

  it('Keep mine keeps the text, stays dirty and updates the mtime so the next change is noticed', async () => {
    const id = await conflict();
    documents.keepMine(id);
    expect(doc(id)).toMatchObject({ text: 'one, edited', mtime: 5000 });
    expect(documents.isDirty(id)).toBe(true);
    expect(documents.bar).toBeNull();
    disk['C:/n/a.md'] = { text: 'third version', mtime: 6000 };
    await documents.handleExternal('C:/n/a.md', 'modified');
    expect(documents.bar?.conflictDocId).toBe(id);
  });

  it('Load from disk replaces the text and makes the document clean', async () => {
    const id = await conflict();
    await documents.loadFromDisk(id);
    expect(doc(id)).toMatchObject({ text: 'one, from disk', savedText: 'one, from disk', mtime: 5000 });
    expect(documents.isDirty(id)).toBe(false);
    expect(documents.bar).toBeNull();
  });

  it('Compare diffs my text against the disk text and offers both resolutions', async () => {
    const id = await conflict();
    await documents.compareWithDisk(id);
    expect(diffs).toEqual([{ old: 'one, edited', new: 'one, from disk' }]);
    expect(documents.compare).toMatchObject({ docId: id, name: 'a.md' });
    expect(documents.compare?.lines).toHaveLength(2);
    await documents.resolveCompare('disk');
    expect(doc(id).text).toBe('one, from disk');
    expect(documents.compare).toBeNull();
  });

  it('closing Compare keeps the conflict bar; Keep mine from it resolves', async () => {
    const id = await conflict();
    await documents.compareWithDisk(id);
    await documents.resolveCompare('mine');
    expect(doc(id).text).toBe('one, edited');
    expect(documents.compare).toBeNull();
    expect(documents.bar).toBeNull();
    expect(documents.isDirty(id)).toBe(true);
  });

  it('a conflict on a background tab is shown when that tab is activated', async () => {
    const a = await openFile('C:/n/a.md', 'a');
    const b = await openFile('C:/n/b.md', 'b');
    documents.setText(a, 'a edited');
    documents.activate(b);
    disk['C:/n/a.md'] = { text: 'a disk', mtime: 5000 };
    await documents.handleExternal('C:/n/a.md', 'modified');
    documents.dismissBar();
    documents.activate(a);
    expect(documents.bar?.conflictDocId).toBe(a);
  });
});

describe('external delete', () => {
  it('keeps the tab open, marks it dirty and says saving will recreate the file', async () => {
    const id = await openFile('C:/n/a.md', 'one');
    expect(documents.isDirty(id)).toBe(false);
    delete disk['C:/n/a.md'];
    await documents.handleExternal('C:/n/a.md', 'deleted');
    expect(doc(id)).toMatchObject({ path: 'C:/n/a.md', text: 'one' });
    expect(documents.isDirty(id)).toBe(true);
    expect(documents.bar).toMatchObject({ tone: 'warning', message: 'a.md was deleted or moved. It stays open; saving will recreate it.' });
    expect(await documents.save(id)).toBe(true);
    expect(saves).toEqual([{ path: 'C:/n/a.md', text: 'one' }]);
    expect(documents.isDirty(id)).toBe(false);
  });

  it('works for an empty document too', async () => {
    const id = await openFile('C:/n/e.md', '');
    await documents.handleExternal('C:/n/e.md', 'deleted');
    expect(documents.isDirty(id)).toBe(true);
  });
});

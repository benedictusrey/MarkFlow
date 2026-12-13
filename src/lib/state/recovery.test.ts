import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { documents } from './documents.svelte';
import { startPersistence } from './persist.svelte';

interface Snap {
  id: string;
  path: string | null;
  name: string;
  text: string;
  encoding: string;
  bom: boolean;
  eol: string;
  savedMtime: number | null;
}
const snap = (over: Partial<Snap>): Snap => ({ id: 'x', path: null, name: 'Untitled', text: '', encoding: 'utf-8', bom: false, eol: 'lf', savedMtime: null, ...over });

let stored: Snap[];
let pushes: Snap[][];
let clears: number;
let watched: string[][];
let disk: Record<string, string>;
let diskMtime: Record<string, number>;

beforeEach(() => {
  stored = [];
  pushes = [];
  clears = 0;
  watched = [];
  disk = {};
  diskMtime = {};
  mockIPC((cmd, args) => {
    const a = args as Record<string, any>;
    switch (cmd) {
      case 'recovery_list':
        return stored;
      case 'recovery_push':
        pushes.push(a.docs);
        return null;
      case 'recovery_clear':
        clears++;
        return null;
      case 'watch_set':
        watched.push(a.paths);
        return null;
      case 'doc_open':
        if (!(a.path in disk)) throw { kind: 'NotFound', message: 'gone' };
        return { path: a.path, text: disk[a.path], encoding: 'utf-8', bom: false, eol: 'lf', mixedEol: false, lossy: false, mtime: diskMtime[a.path] ?? 4000 };
      case 'recent_add':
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

describe('restoring the last session', () => {
  it('opens each snapshot as a dirty tab and says how many were recovered', async () => {
    disk['C:/n/a.md'] = 'on disk';
    stored = [
      snap({ id: 'u1', text: 'a draft with no heading' }),
      snap({ id: 'p1', path: 'C:/n/a.md', name: 'a.md', text: 'edited text', eol: 'crlf', savedMtime: 4000 }),
    ];
    expect(await documents.recoverSession()).toBe(2);
    expect(documents.list.map((d) => d.name)).toEqual(['Untitled', 'a.md']);
    const [u, p] = documents.list;
    expect(u).toMatchObject({ path: null, text: 'a draft with no heading', savedText: '' });
    expect(p).toMatchObject({ path: 'C:/n/a.md', text: 'edited text', savedText: 'on disk', eol: 'crlf' });
    expect(documents.isDirty(u!.id)).toBe(true);
    expect(documents.isDirty(p!.id)).toBe(true);
    expect(documents.bar).toMatchObject({ tone: 'info', message: 'Recovered 2 unsaved documents from your last session.' });
  });

  it('a snapshot whose file is gone stays dirty with its path kept', async () => {
    stored = [snap({ path: 'C:/n/gone.md', name: 'gone.md', text: 'precious' })];
    expect(await documents.recoverSession()).toBe(1);
    expect(documents.list.map((d) => d.name)).toEqual(['gone.md']);
    expect(documents.active).toMatchObject({ path: 'C:/n/gone.md', text: 'precious', savedText: '' });
    expect(documents.isDirty(documents.active.id)).toBe(true);
    expect(documents.bar?.message).toBe('Recovered 1 unsaved document from your last session.');
  });

  it('an untitled snapshot is named after its heading', async () => {
    stored = [snap({ text: '# Trip plan\n\nday one' })];
    await documents.recoverSession();
    expect(documents.active.name).toBe('Trip plan');
  });

  it('with nothing to recover the fresh Untitled tab stays and there is no bar', async () => {
    expect(await documents.recoverSession()).toBe(0);
    expect(documents.list.map((d) => d.name)).toEqual(['Untitled']);
    expect(documents.bar).toBeNull();
  });

  it('a failing recovery_list is not fatal: error bar, and the saved snapshot is not overwritten until an edit', async () => {
    mockIPC((cmd, args) => {
      if (cmd === 'recovery_push') {
        pushes.push((args as any).docs);
        return null;
      }
      if (cmd === 'watch_set') return null;
      throw new Error('boom');
    });
    expect(await documents.recoverSession()).toBe(0);
    expect(documents.bar).toMatchObject({ tone: 'error', message: "Couldn't check for unsaved documents from your last session." });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stop = startPersistence();
    flushSync();
    vi.advanceTimersByTime(1000);
    expect(pushes).toEqual([]);
    documents.setText(documents.active.id, 'typing');
    flushSync();
    vi.advanceTimersByTime(400);
    expect(pushes).toHaveLength(1);
    stop();
  });

  it('F3: an unreadable snapshot is reported with where its bytes were kept, and nothing is pushed over it until an edit', async () => {
    mockIPC((cmd, args) => {
      if (cmd === 'recovery_list') throw 'C:\\data\\recovery\\session.unread-17.json';
      if (cmd === 'recovery_push') {
        pushes.push((args as any).docs);
        return null;
      }
      if (cmd === 'watch_set') return null;
      throw new Error('unexpected ' + cmd);
    });
    expect(await documents.recoverSession()).toBe(0);
    expect(documents.recoveryFailed).toBe(true);
    expect(documents.bar?.tone).toBe('error');
    expect(documents.bar?.message).toContain('C:\\data\\recovery\\session.unread-17.json');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stop = startPersistence();
    flushSync();
    vi.advanceTimersByTime(1000);
    expect(pushes).toEqual([]);
    stop();
  });

  it('a file changed since the snapshot raises the conflict bar instead of adopting the disk text', async () => {
    disk['C:/n/a.md'] = 'theirs';
    diskMtime['C:/n/a.md'] = 2000;
    stored = [snap({ path: 'C:/n/a.md', name: 'a.md', text: 'mine', savedMtime: 1000 })];
    await documents.recoverSession();
    const d = documents.active;
    expect(d.text).toBe('mine');
    expect(documents.isDirty(d.id)).toBe(true);
    expect(documents.bar).toMatchObject({ tone: 'warning', message: 'a.md changed on disk.', conflictDocId: d.id });
    await documents.loadFromDisk(d.id);
    expect(documents.active).toMatchObject({ text: 'theirs', savedText: 'theirs' });
  });

  it('a file whose mtime still matches the snapshot raises no conflict', async () => {
    disk['C:/n/a.md'] = 'theirs';
    diskMtime['C:/n/a.md'] = 1000;
    stored = [snap({ path: 'C:/n/a.md', name: 'a.md', text: 'mine', savedMtime: 1000 })];
    await documents.recoverSession();
    expect(documents.bar?.conflictDocId).toBeUndefined();
    expect(documents.bar?.message).toBe('Recovered 1 unsaved document from your last session.');
  });
});

describe('snapshot of unsaved work', () => {
  it('lists dirty documents only, with untitled text counting as dirty', async () => {
    disk['C:/n/a.md'] = 'one';
    const a = (await documents.open('C:/n/a.md'))!;
    const clean = documents.newUntitled();
    const typed = documents.newUntitled();
    documents.setText(typed, 'hello');
    expect(documents.snapshot().map((s) => s.id)).toEqual([typed]);
    documents.setText(a, 'one more');
    const s = documents.snapshot();
    expect(s.map((x) => x.id)).toEqual([a, typed]);
    expect(s[0]).toMatchObject({ path: 'C:/n/a.md', name: 'a.md', text: 'one more', encoding: 'utf-8', bom: false, eol: 'lf', savedMtime: 4000 });
    expect(s[1]).toMatchObject({ path: null, text: 'hello', savedMtime: null });
    expect(s.some((x) => x.id === clean)).toBe(false);
  });
});

describe('pushing snapshots', () => {
  it('pushes 300 ms after the last change, once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stop = startPersistence();
    flushSync();
    vi.advanceTimersByTime(400);
    pushes.length = 0;
    const id = documents.active.id;
    documents.setText(id, 'h');
    flushSync();
    vi.advanceTimersByTime(200);
    documents.setText(id, 'he');
    flushSync();
    vi.advanceTimersByTime(200);
    expect(pushes).toEqual([]);
    vi.advanceTimersByTime(150);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]).toHaveLength(1);
    expect(pushes[0]![0]).toMatchObject({ id, text: 'he' });
    stop();
  });

  it('pushes an empty set once everything is saved or closed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stop = startPersistence();
    const id = documents.active.id;
    documents.setText(id, 'draft');
    flushSync();
    vi.advanceTimersByTime(350);
    documents.discard(id);
    flushSync();
    vi.advanceTimersByTime(350);
    expect(pushes.at(-1)).toEqual([]);
    stop();
  });

  it('F1: a page that is going away pushes its unsaved work at once, not 300 ms later', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stop = startPersistence();
    flushSync();
    vi.advanceTimersByTime(400);
    pushes.length = 0;
    const id = documents.active.id;
    documents.setText(id, 'typed right before the reload');
    flushSync();
    window.dispatchEvent(new Event('pagehide'));
    expect(pushes).toHaveLength(1);
    expect(pushes[0]![0]).toMatchObject({ id, text: 'typed right before the reload' });
    vi.advanceTimersByTime(400);
    expect(pushes).toHaveLength(1);
    stop();
  });

  it('tells the watcher which files are open whenever that set changes', async () => {
    disk['C:/n/a.md'] = 'one';
    const stop = startPersistence();
    flushSync();
    await documents.open('C:/n/a.md');
    flushSync();
    await Promise.resolve();
    expect(watched.at(-1)).toEqual(['C:/n/a.md']);
    stop();
  });
});

describe('quitting', () => {
  it('a completed quit clears the saved session, whichever choice finished it', async () => {
    documents.setText(documents.active.id, 'x');
    const quitting = documents.requestQuit();
    documents.answerPrompt('discard');
    expect(await quitting).toBe(true);
    expect(clears).toBe(1);
  });

  it('quitting with nothing unsaved clears it too', async () => {
    expect(await documents.requestQuit()).toBe(true);
    expect(clears).toBe(1);
  });

  it('Cancel keeps the saved session', async () => {
    documents.setText(documents.active.id, 'x');
    const quitting = documents.requestQuit();
    documents.answerPrompt('cancel');
    expect(await quitting).toBe(false);
    expect(clears).toBe(0);
  });

  it('after a completed quit no further snapshot is pushed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stop = startPersistence();
    documents.setText(documents.active.id, 'x');
    const quitting = documents.requestQuit();
    documents.answerPrompt('discard');
    await quitting;
    flushSync();
    pushes.length = 0;
    vi.advanceTimersByTime(1000);
    expect(pushes).toEqual([]);
    stop();
  });
});

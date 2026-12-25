import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockBackend, settle } from '../shell/backstage/testSupport';
import { AUTOSAVE_MS, startAutosave } from './autosave.svelte';
import { documents } from './documents.svelte';
import { goalFollows, goalOf, setGoal } from './goal.svelte';
import { startPersistence } from './persist.svelte';
import { settings } from './settings.svelte';
import { noteSettingsFile } from './settingsFile';

const loaded = (path: string, extra = {}) => ({ path, text: `text of ${path}`, encoding: 'utf-8', bom: false, eol: 'lf', mixedEol: false, lossy: false, mtime: 1, ...extra });
const names = () => documents.list.map((d) => d.name);
let stop: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  documents.reset();
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
  clearMocks();
});

const backend = (more = {}) =>
  mockBackend({
    doc_open: (a) => {
      if (String(a.path).includes('gone')) throw { kind: 'NotFound', message: '' };
      return loaded(a.path as string, { lossy: String(a.path).includes('lossy'), linkOnly: String(a.path).includes('linked') });
    },
    doc_save: () => ({ mtime: 2, size: 1 }),
    diff_lines: () => [],
    ...more,
  });

describe('the last session', () => {
  it('brings back tabs, order, pins and the active tab, and nothing about files that are gone', async () => {
    const calls = backend();
    await documents.restore({ files: [{ path: 'C:/p.md', pinned: true }, { path: 'C:/gone.md', pinned: false }, { path: 'C:/b.md', pinned: false }, { path: 'C:/a.md', pinned: false }], active: 'C:/b.md', folder: null });
    expect(names()).toEqual(['p.md', 'b.md', 'a.md']);
    expect(documents.list.map((d) => d.pinned)).toEqual([true, false, false]);
    expect(documents.active.name).toBe('b.md');
    expect(documents.bar).toBeNull();
    expect(calls.of('recent_add')).toHaveLength(0);
  });

  it('puts recovered work back in its place and keeps its text', async () => {
    backend({ recovery_list: () => [{ id: 'x', path: 'C:/b.md', name: 'b.md', text: 'unsaved', encoding: 'utf-8', bom: false, eol: 'lf', savedMtime: 1 }] });
    await documents.recoverSession();
    await documents.restore({ files: [{ path: 'C:/a.md', pinned: false }, { path: 'C:/b.md', pinned: true }], active: null, folder: null });
    expect(names()).toEqual(['b.md', 'a.md']);
    expect(documents.active.text).toBe('unsaved');
    expect(documents.isDirty(documents.active.id)).toBe(true);
  });

  it('that arrives late leaves the screen alone and is not overwritten meanwhile', async () => {
    const calls = backend();
    documents.restoring = true;
    stop = startPersistence();
    await documents.open('C:/new.md');
    await vi.advanceTimersByTimeAsync(400);
    expect(calls.of('session_set')).toHaveLength(0);
    await documents.restore({ files: [{ path: 'C:/a.md', pinned: false }], active: 'C:/a.md', folder: null });
    documents.restoring = false;
    expect(names()).toEqual(['a.md', 'new.md']);
    expect(documents.active.name).toBe('new.md');
    await vi.advanceTimersByTimeAsync(400);
    expect(calls.of('session_set')).toHaveLength(1);
  });

  it('is written when the tabs change, and a quit keeps what was open before it closed a tab', async () => {
    const calls = backend();
    stop = startPersistence();
    await documents.open('C:/a.md');
    await documents.open('C:/b.md');
    await vi.advanceTimersByTimeAsync(400);
    const want = { session: { files: [{ path: 'C:/a.md', pinned: false }, { path: 'C:/b.md', pinned: false }], active: 'C:/b.md', folder: null } };
    expect(calls.of('session_set').at(-1)).toEqual(want);
    documents.setText(documents.active.id, 'changed');
    const quit = documents.requestQuit();
    await vi.advanceTimersByTimeAsync(0);
    documents.answerPrompt('save');
    expect(await quit).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    expect(names()).toEqual(['a.md']);
    expect(calls.of('session_set').at(-1)).toEqual(want);
  });
});

describe('reopen closed file', () => {
  it('goes from the newest back, skips what is open and keeps twenty', async () => {
    backend();
    for (let i = 0; i < 22; i++) documents.discard((await documents.open(`C:/${i}.md`))!);
    expect(documents.closed).toHaveLength(20);
    await documents.open('C:/21.md');
    await documents.reopenClosed();
    expect(documents.active.name).toBe('20.md');
    expect(documents.closed).toHaveLength(18);
  });
});

describe('AutoSave', () => {
  const start = () => {
    stop = startAutosave();
    settings.files.autosave = 'afterDelay';
  };

  it('writes a changed file a second after typing stops, once', async () => {
    const calls = backend();
    start();
    const id = (await documents.open('C:/a.md'))!;
    documents.setText(id, 'one');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MS - 200);
    documents.setText(id, 'two');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MS - 200);
    expect(calls.of('doc_save')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.of('doc_save')).toMatchObject([{ text: 'two', auto: true }]);
    expect(documents.isDirty(id)).toBe(false);
  });

  it('leaves alone what needs an answer first', async () => {
    const calls = backend();
    noteSettingsFile('C:/cfg/settings.json');
    start();
    documents.setText(documents.active.id, 'untitled');
    for (const p of ['C:/lossy.md', 'C:/linked.md', 'C:/cfg/settings.json', 'C:/missing.md']) documents.setText((await documents.open(p))!, 'x');
    documents.pathRemoved('C:/missing.md');
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.of('doc_save')).toHaveLength(0);
    expect(calls.of('dialog_save')).toHaveLength(0);
  });

  it('does not try a failed save again until the text changes', async () => {
    const calls = backend({ doc_save: () => { throw { kind: 'PermissionDenied', message: '' }; } });
    start();
    const id = (await documents.open('C:/a.md'))!;
    documents.setText(id, 'one');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls.of('doc_save')).toHaveLength(1);
    documents.setText(id, 'two');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls.of('doc_save')).toHaveLength(2);
  });

  it('on leaving: another tab or another window', async () => {
    const calls = backend();
    stop = startAutosave();
    settings.files.autosave = 'onFocusChange';
    const id = (await documents.open('C:/a.md'))!;
    await vi.advanceTimersByTimeAsync(10);
    documents.setText(id, 'one');
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.of('doc_save')).toHaveLength(0);
    documents.newUntitled();
    await vi.advanceTimersByTimeAsync(10);
    expect(calls.of('doc_save')).toHaveLength(1);
    documents.setText(id, 'two');
    window.dispatchEvent(new Event('blur'));
    await vi.advanceTimersByTimeAsync(10);
    expect(calls.of('doc_save')).toHaveLength(2);
  });

  it('is off unless asked for', async () => {
    const calls = backend();
    stop = startAutosave();
    documents.setText((await documents.open('C:/a.md'))!, 'one');
    window.dispatchEvent(new Event('blur'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.of('doc_save')).toHaveLength(0);
  });
});

describe('pinned tabs', () => {
  it('sit first, stay in their group and survive Close others and Close to the right', async () => {
    backend();
    for (const n of ['a', 'b', 'c', 'd']) await documents.open(`C:/${n}.md`);
    const id = (n: string) => documents.list.find((d) => d.name === `${n}.md`)!.id;
    documents.togglePin(id('c'));
    expect(names()).toEqual(['c.md', 'a.md', 'b.md', 'd.md']);
    documents.move(3, 0);
    expect(names()).toEqual(['c.md', 'd.md', 'a.md', 'b.md']);
    documents.move(0, 3);
    expect(names()[0]).toBe('c.md');
    await documents.closeRight(id('a'));
    expect(names()).toEqual(['c.md', 'd.md', 'a.md']);
    await documents.closeOthers(id('a'));
    expect(names()).toEqual(['c.md', 'a.md']);
    expect(documents.active.name).toBe('a.md');
    documents.togglePin(id('c'));
    expect(documents.list.some((d) => d.pinned)).toBe(false);
  });

  it('Close others still asks about unsaved work, and Cancel stops it', async () => {
    backend();
    for (const n of ['a', 'b', 'c']) await documents.open(`C:/${n}.md`);
    documents.setText(documents.list[1]!.id, 'unsaved');
    const done = documents.closeOthers(documents.list[2]!.id);
    await vi.advanceTimersByTimeAsync(0);
    expect(documents.active.name).toBe('b.md');
    documents.answerPrompt('cancel');
    expect(await done).toBe(false);
    expect(names()).toEqual(['b.md', 'c.md']);
  });
});

describe('Word documents', () => {
  it('open as a new unsaved document named after the file, which is left alone', async () => {
    const calls = backend({ docx_open: () => ({ text: 'Hello\n', pictures: 2 }) });
    await documents.open('C:/Report.DOCX');
    expect(documents.list).toHaveLength(1);
    expect(documents.active).toMatchObject({ path: null, name: 'Report', text: 'Hello\n' });
    expect(documents.isDirty(documents.active.id)).toBe(true);
    expect(documents.bar?.message).toContain('Pictures left out: 2');
    expect(calls.of('doc_open')).toHaveLength(0);
  });

  it('say why when they cannot be read', async () => {
    backend({ docx_open: () => { throw { kind: 'NotWord' }; } });
    expect(await documents.open('C:/x.docx')).toBeNull();
    expect(documents.bar?.message).toContain("isn't a Word document");
  });
});

it('the word goal moves with an untitled document when it is saved', async () => {
  const calls = backend();
  const doc = { id: 'u1', path: null as string | null };
  await setGoal(doc, 500);
  expect(goalOf(doc)).toBe(500);
  expect(calls.of('settings_set')).toHaveLength(0);
  goalFollows({ ...doc, path: 'C:/a.md' });
  await vi.advanceTimersByTimeAsync(0);
  expect(goalOf({ id: 'u1', path: 'C:/a.md' })).toBe(500);
  await setGoal({ id: 'u1', path: 'C:/a.md' }, 0);
  expect(goalOf({ id: 'u1', path: 'C:/a.md' })).toBe(0);
  await settle();
});

it('compares with the saved file without offering a choice', async () => {
  backend();
  const id = (await documents.open('C:/a.md'))!;
  await documents.compareWithSaved(id);
  expect(documents.compare).toMatchObject({ docId: id, readOnly: true });
});

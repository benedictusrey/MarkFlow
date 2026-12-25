import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  drop: null as null | ((paths: string[], at?: { x: number; y: number }) => void),
  insertImageFiles: vi.fn(async () => {}),
  task: null as null | ((task: 'new' | 'open') => void),
  startupTask: null as 'new' | 'open' | null,
  asked: [] as string[],
  startup: null as null | Promise<string[]>,
  session: null as unknown,
}));

vi.mock('../ipc/api', () => ({
  onOpenPaths: async () => (h.asked.push('onOpenPaths'), () => {}),
  onFilesDropped: async (fn: typeof h.drop) => {
    h.drop = fn;
    return () => {};
  },
  onDocChanged: async () => () => {},
  onCloseRequested: async () => (h.asked.push('onCloseRequested'), () => {}),
  startupPaths: () => (h.asked.push('startupPaths'), h.startup ?? Promise.resolve([])),
  startupTask: async () => h.startupTask,
  onJumpTask: async (fn: typeof h.task) => {
    h.task = fn;
    return () => {};
  },
  recoveryPush: async () => {},
  recoveryFlush: async () => {},
  sessionEnding: async () => false,
  sessionGet: async () => (h.asked.push('sessionGet'), h.session),
}));
vi.mock('../editor/paste', () => ({ insertImageFiles: h.insertImageFiles, isImagePath: (p: string) => /\.png$/i.test(p) }));
vi.mock('./autosave.svelte', () => ({ startAutosave: () => () => {} }));
vi.mock('./persist.svelte', () => ({ startPersistence: () => () => {} }));

import { setActiveEditor } from '../editor/active';
import type { EditorHandle } from '../editor/createEditor';
import { documents } from './documents.svelte';
import { startLifecycle } from './lifecycle';
import { ui } from './ui.svelte';

let stop: () => void;
let open: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  ui.mode = 'markdown';
  ui.split = false;
  ui.locked = false;
  vi.spyOn(documents, 'recoverSession').mockResolvedValue(undefined as never);
  open = vi.spyOn(documents, 'open').mockResolvedValue(null as never);
  setActiveEditor({ view: { state: { readOnly: false }, posAtCoords: () => null } } as unknown as EditorHandle);
  h.insertImageFiles.mockClear();
  stop = await startLifecycle();
});
afterEach(() => {
  stop();
  setActiveEditor(null);
  vi.restoreAllMocks();
});

describe('files dropped on the window', () => {
  it('puts an image into the document while editing', async () => {
    h.drop!(['C:\\pics\\a.png', 'C:\\docs\\n.md']);
    await vi.waitFor(() => expect(h.insertImageFiles).toHaveBeenCalledTimes(1));
    expect(open).toHaveBeenCalledWith('C:\\docs\\n.md');
  });

  it('copies nothing in Preview, but a dropped .md file still opens as a tab', async () => {
    ui.mode = 'preview';
    h.drop!(['C:\\pics\\a.png', 'C:\\docs\\n.md']);
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith('C:\\docs\\n.md'));
    expect(h.insertImageFiles).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('copies nothing while the editor is locked', async () => {
    ui.locked = true;
    h.drop!(['C:\\pics\\a.png']);
    await new Promise((r) => setTimeout(r, 10));
    expect(h.insertImageFiles).not.toHaveBeenCalled();
  });

  it('works in split view', async () => {
    ui.mode = 'preview';
    ui.split = true;
    h.drop!(['C:\\pics\\a.png']);
    await vi.waitFor(() => expect(h.insertImageFiles).toHaveBeenCalledTimes(1));
  });
});

describe('Jump List tasks', () => {
  it('a second launch from New document opens an untitled tab, from Open… the open dialog', async () => {
    const fresh = vi.spyOn(documents, 'newUntitled').mockReturnValue(undefined as never);
    h.task!('new');
    expect(fresh).toHaveBeenCalledTimes(1);
    h.task!('open');
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith());
  });

  it('a first launch from Open… shows the open dialog once the app is up', async () => {
    stop();
    open.mockClear();
    h.startupTask = 'open';
    stop = await startLifecycle();
    h.startupTask = null;
    expect(open).toHaveBeenCalledWith();
  });
});

describe('the start', () => {
  // Asked one after another these cost a tenth of a second in which the window held "Untitled" instead of the file.
  it('asks for everything at once instead of waiting for each answer', async () => {
    stop();
    h.asked = [];
    let release!: () => void;
    vi.spyOn(documents, 'recoverSession').mockImplementation(() => {
      h.asked.push('recoverSession');
      return new Promise((r) => (release = () => r(0)));
    });
    const started = startLifecycle();
    await Promise.resolve();
    expect(h.asked).toEqual(expect.arrayContaining(['onOpenPaths', 'onCloseRequested', 'recoverSession', 'startupPaths']));
    release();
    stop = await started;
  });

  it('brings back the last session between the recovered work and the named files', async () => {
    stop();
    const order: string[] = [];
    h.startup = Promise.resolve(['C:/a.md']);
    h.session = { files: [{ path: 'C:/s.md', pinned: false }], active: null, folder: null };
    vi.spyOn(documents, 'recoverSession').mockImplementation(async () => (order.push('recovered'), 0));
    vi.spyOn(documents, 'restore').mockImplementation(async (s) => void order.push(...s.files.map((f) => f.path)));
    vi.spyOn(documents, 'openMany').mockImplementation(async (paths) => (order.push(...paths), null));
    stop = await startLifecycle();
    h.startup = h.session = null;
    expect(order).toEqual(['recovered', 'C:/s.md', 'C:/a.md']);
  });

  // One file of the last session on a network share that is away took the start with it.
  it('a last session that does not answer does not hold up the named file', async () => {
    stop();
    const order: string[] = [];
    h.startup = Promise.resolve(['C:/a.md']);
    let answer!: (s: unknown) => void;
    h.session = new Promise((r) => (answer = r));
    vi.spyOn(documents, 'restore').mockImplementation(async (s) => void order.push(`${s.files[0]!.path} late: ${documents.restoring}`));
    vi.spyOn(documents, 'openMany').mockImplementation(async (paths) => (order.push(...paths), null));
    stop = await startLifecycle();
    expect(order).toEqual(['C:/a.md']);
    expect(documents.restoring).toBe(true);
    answer({ files: [{ path: 'C:/s.md', pinned: false }], active: null, folder: null });
    await vi.waitFor(() => expect(documents.restoring).toBe(false));
    h.startup = h.session = null;
    expect(order).toEqual(['C:/a.md', 'C:/s.md late: true']);
  });

  it('opens the named files after the recovered ones, in the order given', async () => {
    stop();
    const order: string[] = [];
    h.startup = Promise.resolve(['C:/a.md', 'C:/b.md']);
    vi.spyOn(documents, 'recoverSession').mockImplementation(async () => (order.push('recovered'), 0));
    vi.spyOn(documents, 'openMany').mockImplementation(async (paths) => (order.push(...paths), null));
    stop = await startLifecycle();
    h.startup = null;
    expect(order).toEqual(['recovered', 'C:/a.md', 'C:/b.md']);
  });
});

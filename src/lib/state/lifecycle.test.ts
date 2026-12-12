import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  drop: null as null | ((paths: string[], at?: { x: number; y: number }) => void),
  insertImageFiles: vi.fn(async () => {}),
  task: null as null | ((task: 'new' | 'open') => void),
  startupTask: null as 'new' | 'open' | null,
}));

vi.mock('../ipc/api', () => ({
  onOpenPaths: async () => () => {},
  onFilesDropped: async (fn: typeof h.drop) => {
    h.drop = fn;
    return () => {};
  },
  onDocChanged: async () => () => {},
  onCloseRequested: async () => () => {},
  startupPaths: async () => [],
  startupTask: async () => h.startupTask,
  onJumpTask: async (fn: typeof h.task) => {
    h.task = fn;
    return () => {};
  },
  recoveryPush: async () => {},
  recoveryFlush: async () => {},
  sessionEnding: async () => false,
}));
vi.mock('../editor/paste', () => ({ insertImageFiles: h.insertImageFiles, isImagePath: (p: string) => /\.png$/i.test(p) }));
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

// Wires the document store to the outside world: launch arguments, second launches, drag and drop,
// and the window close button.
import {
  onCloseRequested,
  onDocChanged,
  onFilesDropped,
  onJumpTask,
  onOpenPaths,
  recoveryFlush,
  recoveryPush,
  sessionEnding,
  sessionGet,
  startupPaths,
  startupTask,
  type JumpTask,
} from '../ipc/api';
import { activeEditor, editorEditable } from '../editor/active';
import { insertImageFiles, isImagePath } from '../editor/paste';
import { documents } from './documents.svelte';
import { startAutosave } from './autosave.svelte';
import { startPersistence } from './persist.svelte';
import { openFolderAt } from './workspace.svelte';

/** How long the start waits for the files of the last session. */
const SESSION_WAIT_MS = 500;

async function openAll(paths: string[]): Promise<void> {
  if (paths.length > 0) await documents.openMany(paths);
}

/** A Jump List task: a new untitled tab, or the open dialog. */
function runTask(task: JumpTask | null): void {
  if (task === 'new') documents.newUntitled();
  else if (task === 'open') void documents.open();
}

/** Image files go into the document (copied beside it); anything else opens as a tab, as before. */
async function filesDropped(paths: string[], at?: { x: number; y: number }): Promise<void> {
  const editor = activeEditor();
  // Where nothing can be edited (Preview, locked) an image is not copied anywhere.
  const editable = editor !== null && editorEditable();
  const images = paths.filter(isImagePath);
  if (editor && editable && images.length > 0) {
    await insertImageFiles(editor.view, images, at ? (editor.view.posAtCoords(at) ?? undefined) : undefined);
  }
  await openAll(paths.filter((p) => !isImagePath(p)));
}

/** Windows is shutting down: no questions, just make sure the unsaved work is on disk for next time. */
async function closeRequested(): Promise<boolean> {
  let ending = false;
  try {
    ending = await sessionEnding();
  } catch {
    // Not running inside the Tauri shell.
  }
  if (!ending) return documents.requestQuit();
  try {
    await recoveryPush(documents.snapshot());
    await recoveryFlush();
  } catch {
    // The periodic snapshot is the fallback.
  }
  return true;
}

/** Start listening and open any files named on the command line. Returns a function that stops it. */
export async function startLifecycle(): Promise<() => void> {
  const stops: Array<() => void> = [];
  const listen = async (subscribe: () => Promise<() => void>) => {
    try {
      stops.push(await subscribe());
    } catch {
      // Not running inside the Tauri shell (unit tests, plain browser): nothing to listen to.
    }
  };
  // Everything is asked for at once: one round trip to the backend instead of eight in a row. Outside the Tauri shell
  // each of these fails, and there is nothing to open.
  const listening = Promise.all([
    listen(() => onOpenPaths((paths) => void openAll(paths))),
    listen(() => onJumpTask(runTask)),
    listen(() => onFilesDropped((paths, at) => void filesDropped(paths, at))),
    listen(() => onDocChanged((c) => void documents.handleExternal(c.path, c.kind))),
    listen(() => onCloseRequested(closeRequested)),
  ]);
  const named = startupPaths().catch((): string[] => []);
  const task = startupTask().catch(() => null);
  const last = sessionGet().catch(() => null);
  // Unsaved work from the last session comes back before any file named on the command line opens.
  await documents.recoverSession();
  const restored = last
    .then(async (session) => {
      if (session?.files?.length) await documents.restore(session);
      if (session?.folder) void openFolderAt(session.folder, true);
    })
    .finally(() => (documents.restoring = false));
  // A share that is away takes many seconds to say so: past this the start goes on and the session joins later.
  const slow = new Promise<true>((r) => setTimeout(() => r(true), SESSION_WAIT_MS));
  if ((await Promise.race([restored, slow])) === true) documents.restoring = true;
  stops.push(startPersistence(), startAutosave());
  await openAll(await named);
  runTask(await task);
  await listening;
  return () => stops.forEach((stop) => stop());
}

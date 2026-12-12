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
  startupPaths,
  startupTask,
  type JumpTask,
} from '../ipc/api';
import { activeEditor, editorEditable } from '../editor/active';
import { insertImageFiles, isImagePath } from '../editor/paste';
import { documents } from './documents.svelte';
import { startPersistence } from './persist.svelte';

async function openAll(paths: string[]): Promise<void> {
  for (const p of paths) await documents.open(p);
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
  await listen(() => onOpenPaths((paths) => void openAll(paths)));
  await listen(() => onJumpTask(runTask));
  await listen(() => onFilesDropped((paths, at) => void filesDropped(paths, at)));
  await listen(() => onDocChanged((c) => void documents.handleExternal(c.path, c.kind)));
  await listen(() => onCloseRequested(closeRequested));
  // Unsaved work from the last session comes back before any file named on the command line opens.
  await documents.recoverSession();
  stops.push(startPersistence());
  try {
    await openAll(await startupPaths());
  } catch {
    // No launch arguments available.
  }
  try {
    runTask(await startupTask());
  } catch {
    // Not running inside the Tauri shell.
  }
  return () => stops.forEach((stop) => stop());
}

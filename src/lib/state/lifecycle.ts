// Wires the document store to the outside world: launch arguments, second launches, drag and drop,
// and the window close button.
import {
  onCloseRequested,
  onDocChanged,
  onFilesDropped,
  onOpenPaths,
  recoveryFlush,
  recoveryPush,
  sessionEnding,
  startupPaths,
} from '../ipc/api';
import { documents } from './documents.svelte';
import { startPersistence } from './persist.svelte';

async function openAll(paths: string[]): Promise<void> {
  for (const p of paths) await documents.open(p);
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
  await listen(() => onFilesDropped((paths) => void openAll(paths)));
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
  return () => stops.forEach((stop) => stop());
}

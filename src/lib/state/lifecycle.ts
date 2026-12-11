// Wires the document store to the outside world: launch arguments, second launches, drag and drop,
// and the window close button.
import { onCloseRequested, onFilesDropped, onOpenPaths, startupPaths } from '../ipc/api';
import { documents } from './documents.svelte';

async function openAll(paths: string[]): Promise<void> {
  for (const p of paths) await documents.open(p);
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
  await listen(() => onCloseRequested(() => documents.requestQuit()));
  try {
    await openAll(await startupPaths());
  } catch {
    // No launch arguments available.
  }
  return () => stops.forEach((stop) => stop());
}

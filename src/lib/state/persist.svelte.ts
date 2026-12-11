// Keeps the backend informed: which files are open (for change detection) and which documents hold
// unsaved work (for hot exit).
import { recoveryPush, watchSet } from '../ipc/api';
import { documents } from './documents.svelte';

/** A change to the unsaved set is sent this long after the last edit. */
export const PUSH_DELAY_MS = 300;

/** Start syncing; returns a function that stops it. */
export function startPersistence(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopEffects = $effect.root(() => {
    $effect(() => {
      const paths = documents.list.map((d) => d.path).filter((p): p is string => p !== null);
      watchSet(paths).catch(() => {});
    });
    $effect(() => {
      // Reading the snapshot subscribes to every document's text, path and saved state.
      void documents.snapshot();
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!documents.exiting && !documents.recoveryFailed) recoveryPush(documents.snapshot()).catch(() => {});
      }, PUSH_DELAY_MS);
    });
  });
  return () => {
    clearTimeout(timer);
    stopEffects();
  };
}

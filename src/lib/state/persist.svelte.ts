// Keeps the backend informed: which files are open (for change detection) and which documents hold
// unsaved work (for hot exit).
import { recoveryPush, watchSet } from '../ipc/api';
import { documents } from './documents.svelte';

/** A change to the unsaved set is sent this long after the last edit. */
export const PUSH_DELAY_MS = 300;

/** Start syncing; returns a function that stops it. */
export function startPersistence(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const push = () => {
    if (!documents.exiting && !documents.recoveryFailed) recoveryPush(documents.snapshot()).catch(() => {});
  };
  // F1: a page that is going away (a reload, however it came) hands over what it holds now, not 300 ms later. The
  // backend writes the pushed set before the next page lists what to recover.
  const leaving = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    push();
  };
  window.addEventListener('pagehide', leaving);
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
        timer = undefined;
        push();
      }, PUSH_DELAY_MS);
    });
  });
  return () => {
    window.removeEventListener('pagehide', leaving);
    clearTimeout(timer);
    stopEffects();
  };
}

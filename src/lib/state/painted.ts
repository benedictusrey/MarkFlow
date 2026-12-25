// Knowing when what was just changed is on the page.
import { tick } from 'svelte';

/** Where the browser gives no frames (a hidden window, tests) this is how long to wait for one. */
const NO_FRAME_MS = 100;

/** Resolves when the state as it is now has been drawn: Svelte's update, then the frame after it. */
export async function painted(): Promise<void> {
  await tick();
  await new Promise<void>((done) => {
    const timer = setTimeout(done, NO_FRAME_MS);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer);
        done();
      }),
    );
  });
}

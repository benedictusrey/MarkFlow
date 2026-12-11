// Tracks open modal dialogs so global shortcuts can stand down while one is showing.
let depth = 0;

/** How many modals are open (the backstage counts as one). */
export const modalDepth = (): number => depth;

export const isModalOpen = (): boolean => depth > 0;

/** Mark a modal as open; returns the function that marks it closed. */
export function enterModal(): () => void {
  depth++;
  let done = false;
  return () => {
    if (!done) {
      done = true;
      depth--;
    }
  };
}

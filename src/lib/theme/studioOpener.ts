// What had the focus when the Theme Studio was asked for. The Studio is a lazy chunk, and the page behind it is made
// inert the moment it is asked for, which drops the focus; by the time the chunk is up the element is no longer the
// active one, so the command notes it here and the Studio gives the focus back to it when it closes.
let opener: HTMLElement | null = null;

export function rememberOpener(): void {
  opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
}

/** The element to give the focus back to, once. */
export function takeOpener(): HTMLElement | null {
  const el = opener;
  opener = null;
  return el;
}

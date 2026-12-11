// A short window after the app itself sent a synthetic Alt tap (the Snap Layouts helper taps Alt to hide the
// flyout's number badges). Anything that reacts to a bare Alt key (KeyTips) ignores Alt events while it is open.

/** How long after a snap call an Alt-only key event is the helper's, not the user's. */
export const ALT_SUPPRESS_MS = 300;

let until = 0;

/** The app is about to send (or has just sent) a synthetic Alt tap. */
export function noteSyntheticAlt(now: number = Date.now()): void {
  until = now + ALT_SUPPRESS_MS;
}

export const altSuppressedUntil = (): number => until;

export function isAltSuppressed(now: number = Date.now()): boolean {
  return now < until;
}

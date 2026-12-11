// The floating suggestion surfaces that are up (a completion popover, ghost text, the quick-fix menu): at most one
// at a time (A7 rule 1). Tab and Esc ask here (rule 4): Tab accepts only when a ghost or a popover is visible,
// otherwise it keeps doing what it did; Esc dismisses the surface that is up.
import type { KeyBinding } from '@codemirror/view';
import type { FloatingKind } from './policy';

export interface Surface {
  kind: FloatingKind;
  /** Take the suggestion (Tab). Only ghost text and completion popovers are asked. */
  accept?(): boolean;
  /** Take one word of it (Ctrl+Right), for ghost text. */
  acceptWord?(): boolean;
  dismiss(): void;
}

let current: Surface | null = null;
const listeners = new Set<() => void>();

/** A surface came up. A completion popover replaces ghost text; anything else already up is dismissed first. */
export function showSurface(surface: Surface): () => void {
  if (current && current !== surface) current.dismiss();
  current = surface;
  listeners.forEach((cb) => cb());
  return () => hideSurface(surface);
}

export function hideSurface(surface: Surface): void {
  if (current !== surface) return;
  current = null;
  listeners.forEach((cb) => cb());
}

export const visibleSurface = (): Surface | null => current;
export const subscribeSurface = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

/** Placed before every other binding of the editor, so a visible suggestion gets the key and nothing else does. */
export const suggestKeymap: KeyBinding[] = [
  { key: 'Tab', run: () => (current?.kind === 'completion' || current?.kind === 'ghost') && current.accept?.() === true },
  { key: 'Mod-ArrowRight', run: () => current?.kind === 'ghost' && current.acceptWord?.() === true },
  {
    key: 'Escape',
    run: () => {
      if (!current) return false;
      current.dismiss();
      return true;
    },
  },
];

import { afterEach, describe, expect, it } from 'vitest';
import { bindKeys } from '../commands/keymap';
import { register } from '../commands/registry';
import { ALT_SUPPRESS_MS, altSuppressedUntil, isAltSuppressed, noteSyntheticAlt } from './altGuard';

afterEach(() => noteSyntheticAlt(-ALT_SUPPRESS_MS));

describe('synthetic Alt guard', () => {
  it('suppresses Alt for 300 ms after a note and not before or after', () => {
    expect(ALT_SUPPRESS_MS).toBe(300);
    noteSyntheticAlt(1000);
    expect(altSuppressedUntil()).toBe(1300);
    expect(isAltSuppressed(1000)).toBe(true);
    expect(isAltSuppressed(1299)).toBe(true);
    expect(isAltSuppressed(1300)).toBe(false);
    noteSyntheticAlt(-ALT_SUPPRESS_MS);
    expect(isAltSuppressed(1)).toBe(false);
  });

  it('is ignored by the global key handling for Alt-only events while it lasts', () => {
    const seen: string[] = [];
    const off = register({ id: 'test.alt', title: 'x', keys: ['Alt-q'], run: () => void seen.push('q') });
    const target = new EventTarget() as unknown as HTMLElement;
    const stop = bindKeys(target);
    const alt = () => {
      const e = new KeyboardEvent('keydown', { key: 'Alt', altKey: true, cancelable: true });
      target.dispatchEvent(e);
      return e.defaultPrevented;
    };
    noteSyntheticAlt();
    expect(alt()).toBe(false);
    // A real shortcut still works.
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', altKey: true, cancelable: true }));
    expect(seen).toEqual(['q']);
    stop();
    off();
  });
});

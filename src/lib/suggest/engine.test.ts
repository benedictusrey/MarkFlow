import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings, settings } from '../state/settings.svelte';
import { disposeSuggestionWatcher, onSuggestionSettings, suggestionConfigKey } from './engine.svelte';

beforeEach(() => Object.assign(settings, defaultSettings()));
afterEach(() => disposeSuggestionWatcher());

describe('watching the suggestion settings', () => {
  it('tells its listeners when the level changes', () => {
    const cb = vi.fn();
    const off = onSuggestionSettings(cb);
    flushSync();
    settings.suggestions.intensity = 'helpful';
    flushSync();
    expect(cb).toHaveBeenCalledTimes(1);
    off();
  });

  it('stops watching when the last listener leaves, and starts again with the next', () => {
    const cb = vi.fn();
    onSuggestionSettings(cb)();
    settings.suggestions.intensity = 'helpful';
    flushSync();
    expect(cb).not.toHaveBeenCalled();
    const next = vi.fn();
    const off = onSuggestionSettings(next);
    flushSync();
    settings.suggestions.intensity = 'quiet';
    flushSync();
    expect(next).toHaveBeenCalledTimes(1);
    off();
  });

  it('can be disposed (tests, hot reload), and is recreated on the next listener', () => {
    const cb = vi.fn();
    const off = onSuggestionSettings(cb);
    flushSync();
    disposeSuggestionWatcher();
    settings.suggestions.kinds.hygiene = false;
    flushSync();
    expect(cb).not.toHaveBeenCalled();
    off();
    const again = vi.fn();
    const offAgain = onSuggestionSettings(again);
    flushSync();
    settings.suggestions.kinds.hygiene = true;
    flushSync();
    expect(again).toHaveBeenCalledTimes(1);
    offAgain();
  });
});

describe('the key a document was judged under', () => {
  it('changes with the level, a kind, a turned-off rule and the sources', () => {
    const base = suggestionConfigKey('d1', ['hygiene']);
    expect(suggestionConfigKey('d1', ['hygiene'])).toBe(base);
    expect(suggestionConfigKey('d1', ['hygiene', 'spell'])).not.toBe(base);
    settings.suggestions.kinds.hygiene = false;
    expect(suggestionConfigKey('d1', ['hygiene'])).not.toBe(base);
    settings.suggestions.kinds.hygiene = true;
    settings.suggestions.disabledRules = ['hygiene.trailing-spaces'];
    expect(suggestionConfigKey('d1', ['hygiene'])).not.toBe(base);
    settings.suggestions.disabledRules = [];
    settings.suggestions.intensity = 'off';
    expect(suggestionConfigKey('d1', ['hygiene'])).not.toBe(base);
  });
});

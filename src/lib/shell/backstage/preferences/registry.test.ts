import { afterEach, describe, expect, it } from 'vitest';
import { preferencesSections, registerPreferencesSection } from './registry.svelte';

const Stub = (() => {}) as never;

describe('preferences section registry', () => {
  const offs: Array<() => void> = [];
  afterEach(() => {
    offs.splice(0).forEach((off) => off());
  });

  it('lists sections by order, then by registration', () => {
    offs.push(registerPreferencesSection({ id: 'z', title: 'Z', order: 20, component: Stub }));
    offs.push(registerPreferencesSection({ id: 'a', title: 'A', order: 10, component: Stub }));
    offs.push(registerPreferencesSection({ id: 'b', title: 'B', order: 20, component: Stub }));
    expect(preferencesSections().map((s) => s.id)).toEqual(['a', 'z', 'b']);
  });

  it('refuses a second section with the same id, and one function removes a section', () => {
    const off = registerPreferencesSection({ id: 'x', title: 'X', order: 1, component: Stub });
    expect(() => registerPreferencesSection({ id: 'x', title: 'X', order: 2, component: Stub })).toThrow();
    off();
    expect(preferencesSections().some((s) => s.id === 'x')).toBe(false);
  });

  it('puts the built-in sections in the order of the File page: General first, Advanced last', async () => {
    const { registerBuiltinSections } = await import('./builtin');
    offs.push(registerBuiltinSections());
    // Later tasks add Suggestions and AI providers between Preview and Appearance.
    offs.push(registerPreferencesSection({ id: 'suggestions', title: 'Suggestions', order: 40, component: Stub }));
    offs.push(registerPreferencesSection({ id: 'ai', title: 'AI providers', order: 50, component: Stub }));
    expect(preferencesSections().map((s) => s.id)).toEqual(['general', 'editor', 'preview', 'suggestions', 'ai', 'appearance', 'files', 'keyboard', 'advanced']);
  });
});

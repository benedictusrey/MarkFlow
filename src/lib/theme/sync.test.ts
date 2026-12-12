import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { settings, defaultSettings } from '../state/settings.svelte';
import { builtinTheme } from './builtin';
import { startThemeSync, themeState } from './sync.svelte';

type Listener = () => void;
let dark = true;
let listeners: Listener[] = [];
let stop: (() => void) | undefined;

beforeEach(() => {
  dark = true;
  listeners = [];
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() {
      return q.includes('dark') ? dark : false;
    },
    media: q,
    addEventListener: (_: string, l: Listener) => listeners.push(l),
    removeEventListener: (_: string, l: Listener) => (listeners = listeners.filter((x) => x !== l)),
  }));
  Object.assign(settings, defaultSettings());
  localStorage.clear();
});
afterEach(() => {
  stop?.();
  stop = undefined;
  document.getElementById('mf-theme')?.remove();
  vi.unstubAllGlobals();
});

const bg = () => document.getElementById('mf-theme')?.textContent ?? '';

describe('theme sync', () => {
  it('applies the theme the settings and the system call for', () => {
    settings.theme = { id: 'dusk', followSystem: true, dark: 'graphite', light: 'linen' };
    stop = startThemeSync();
    flushSync();
    expect(bg()).toContain(builtinTheme('graphite')!.colors['--bg-editor']);
    expect(themeState.id).toBe('graphite');
  });
  it('reacts when the system changes between light and dark', () => {
    settings.theme = { id: 'dusk', followSystem: true, dark: 'graphite', light: 'linen' };
    stop = startThemeSync();
    flushSync();
    dark = false;
    listeners.forEach((l) => l());
    flushSync();
    expect(themeState.id).toBe('linen');
    expect(bg()).toContain(builtinTheme('linen')!.colors['--bg-editor']);
  });
  it('ignores the system when following is off', () => {
    settings.theme = { id: 'fjord', followSystem: false, dark: 'dusk', light: 'dawn' };
    stop = startThemeSync();
    flushSync();
    dark = false;
    listeners.forEach((l) => l());
    flushSync();
    expect(themeState.id).toBe('fjord');
  });
  it('switches when the chosen theme changes, and counts the switch', () => {
    settings.theme = { id: 'dusk', followSystem: false, dark: 'dusk', light: 'dawn' };
    stop = startThemeSync();
    flushSync();
    const rev = themeState.rev;
    settings.theme.id = 'hc-light';
    flushSync();
    expect(themeState.id).toBe('hc-light');
    expect(themeState.rev).toBe(rev + 1);
    expect(document.documentElement.dataset.themeKind).toBe('hc');
  });
  it('does not touch the DOM again when nothing about the theme changed', () => {
    settings.theme = { id: 'dusk', followSystem: false, dark: 'dusk', light: 'dawn' };
    stop = startThemeSync();
    flushSync();
    const rev = themeState.rev;
    settings.editor.fontSize = 20;
    flushSync();
    expect(themeState.rev).toBe(rev);
  });
  it('remembers what it applied, so the next start paints it before the settings load', () => {
    settings.theme = { id: 'linen', followSystem: false, dark: 'dusk', light: 'dawn' };
    stop = startThemeSync();
    flushSync();
    expect(localStorage.getItem('mf-theme')).toBe('linen');
  });
  it('stops listening when stopped', () => {
    stop = startThemeSync();
    flushSync();
    stop();
    stop = undefined;
    expect(listeners).toHaveLength(0);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { settings, defaultSettings, loadSettings, markSettingsLoaded, resetSettingsLoaded, settingsLoad } from '../state/settings.svelte';
import { builtinTheme } from './builtin';
import { backdropIsDark, bootTheme, showTheme, startThemeSync, themeState } from './sync.svelte';
import { generateTheme } from './factory';
import { userThemes } from './userThemes.svelte';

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
  markSettingsLoaded();
  themeState.rev = 0;
  themeState.id = 'dusk';
  userThemes.list = [];
  userThemes.loaded = true;
});
afterEach(() => {
  stop?.();
  stop = undefined;
  document.getElementById('mf-theme')?.remove();
  resetSettingsLoaded();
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
  it('keeps the remembered theme until the saved settings are known (no defaults in between)', () => {
    localStorage.setItem('mf-theme', 'linen');
    resetSettingsLoaded();
    bootTheme();
    expect(themeState.id).toBe('linen');
    const rev = themeState.rev;
    stop = startThemeSync();
    flushSync();
    // The settings are still the defaults (follow system, dark system): nothing may be shown, nothing remembered over it.
    expect(themeState.id).toBe('linen');
    expect(themeState.rev).toBe(rev);
    expect(bg()).toContain(builtinTheme('linen')!.colors['--bg-editor']);
    expect(localStorage.getItem('mf-theme')).toBe('linen');
    // The saved settings arrive and say Linen too: still no intermediate show.
    settings.theme = { id: 'linen', followSystem: false, dark: 'dusk', light: 'dawn' };
    markSettingsLoaded();
    flushSync();
    expect(themeState.rev).toBe(rev);
    // And if they say something else, that is shown.
    settings.theme.id = 'fjord';
    flushSync();
    expect(themeState.id).toBe('fjord');
  });
  it('keeps the remembered theme when the saved settings cannot be read', async () => {
    localStorage.setItem('mf-theme', 'linen');
    resetSettingsLoaded();
    bootTheme();
    stop = startThemeSync();
    mockIPC(() => {
      throw new Error('unreadable');
    });
    await loadSettings().catch(() => {});
    flushSync();
    clearMocks();
    expect(settingsLoad.done).toBe(false);
    expect(themeState.id).toBe('linen');
    expect(bg()).toContain(builtinTheme('linen')!.colors['--bg-editor']);
    expect(localStorage.getItem('mf-theme')).toBe('linen');
  });
  it('a settings reply from a save counts as the settings being known', async () => {
    resetSettingsLoaded();
    mockIPC(() => ({ ...defaultSettings(), theme: { id: 'fjord', followSystem: false, dark: 'dusk', light: 'dawn' } }));
    stop = startThemeSync();
    const { update } = await import('../state/settings.svelte');
    await update({ theme: { id: 'fjord' } });
    flushSync();
    clearMocks();
    expect(themeState.id).toBe('fjord');
  });
  it('showTheme shows a theme at once, and the settings arriving later for the same theme change nothing', () => {
    stop = startThemeSync();
    flushSync();
    showTheme('tidewater');
    const rev = themeState.rev;
    expect(themeState.id).toBe('tidewater');
    settings.theme = { id: 'tidewater', followSystem: false, dark: 'dusk', light: 'dawn' };
    flushSync();
    expect(themeState.rev).toBe(rev);
  });
  it('times a switch from the call until after the next paint', async () => {
    stop = startThemeSync();
    flushSync();
    await new Promise((r) => setTimeout(r, 120)); // the frames of earlier tests
    performance.clearMeasures('mf-theme-switch');
    showTheme('graphite', performance.now() - 5);
    await new Promise((r) => setTimeout(r, 120));
    const m = performance.getEntriesByName('mf-theme-switch');
    expect(m).toHaveLength(1);
    expect(m[0]!.duration).toBeGreaterThanOrEqual(5);
  });
  it('knows whether the system is dark', () => {
    stop = startThemeSync();
    flushSync();
    expect(themeState.systemDark).toBe(true);
    dark = false;
    listeners.forEach((l) => l());
    flushSync();
    expect(themeState.systemDark).toBe(false);
  });
  it('stops listening when stopped', () => {
    stop = startThemeSync();
    flushSync();
    stop();
    stop = undefined;
    expect(listeners).toHaveLength(0);
  });

  describe('user themes', () => {
    const mine = generateTheme({ kind: 'light', accent: '#3a5bd9', paper: '#f4ecd8', name: 'Paper' });
    it('waits for the list of user themes before it decides, then shows the chosen one', () => {
      userThemes.loaded = false;
      settings.theme = { id: 'user:paper', followSystem: false, dark: 'dusk', light: 'dawn' };
      stop = startThemeSync();
      flushSync();
      expect(themeState.rev).toBe(0);
      userThemes.list = [{ id: 'user:paper', def: mine }];
      userThemes.loaded = true;
      flushSync();
      expect(themeState.id).toBe('user:paper');
      expect(bg()).toContain('#f4ecd8');
      expect(document.documentElement.dataset.theme).toBe('user:paper');
    });
    it('shows the new colours when the chosen user theme is saved again under the same name', () => {
      settings.theme = { id: 'user:paper', followSystem: false, dark: 'dusk', light: 'dawn' };
      userThemes.list = [{ id: 'user:paper', def: mine }];
      stop = startThemeSync();
      flushSync();
      expect(bg()).toContain('#f4ecd8');
      userThemes.list = [{ id: 'user:paper', def: generateTheme({ kind: 'light', accent: '#3a5bd9', paper: '#eef6ee', name: 'Paper' }) }];
      flushSync();
      expect(bg()).toContain('#eef6ee');
      expect(themeState.id).toBe('user:paper');
    });
    it('falls back to the default of the system kind when the user theme is gone', () => {
      settings.theme = { id: 'user:gone', followSystem: false, dark: 'dusk', light: 'dawn' };
      stop = startThemeSync();
      flushSync();
      expect(themeState.id).toBe('dusk');
    });
    it('falls back to the default of the gone theme\'s own kind, remembered from the last time it was on screen', () => {
      dark = true;
      settings.theme = { id: 'user:paper', followSystem: false, dark: 'dusk', light: 'dawn' };
      userThemes.list = [{ id: 'user:paper', def: mine }];
      stop = startThemeSync();
      flushSync();
      expect(themeState.id).toBe('user:paper');
      userThemes.list = [];
      flushSync();
      expect(themeState.id).toBe('dawn');
    });
    it('uses the remembered theme of the last run when the file vanished while the app was closed', () => {
      localStorage.setItem('mf-theme', 'user:paper');
      localStorage.setItem('mf-theme-def', JSON.stringify(mine));
      settings.theme = { id: 'user:paper', followSystem: false, dark: 'dusk', light: 'dawn' };
      stop = startThemeSync();
      flushSync();
      expect(themeState.id).toBe('dawn');
    });
    it('reads the user themes at start only when the settings name one', async () => {
      const calls: string[] = [];
      mockIPC((cmd) => {
        calls.push(cmd);
        return cmd === 'themes_list' ? [{ id: 'user:paper', def: mine }] : null;
      });
      userThemes.loaded = false;
      settings.theme = { id: 'linen', followSystem: false, dark: 'dusk', light: 'dawn' };
      stop = startThemeSync();
      flushSync();
      await new Promise((r) => setTimeout(r, 10));
      expect(calls).not.toContain('themes_list');
      settings.theme = { id: 'user:paper', followSystem: false, dark: 'dusk', light: 'dawn' };
      flushSync();
      await vi.waitFor(() => expect(calls).toContain('themes_list'));
      await vi.waitFor(() => expect(themeState.id).toBe('user:paper'));
      clearMocks();
    });
    it('does not wait for the list when no user theme is wanted', () => {
      userThemes.loaded = false;
      settings.theme = { id: 'linen', followSystem: false, dark: 'dusk', light: 'dawn' };
      stop = startThemeSync();
      flushSync();
      expect(themeState.id).toBe('linen');
    });
    it('remembers a user theme whole, so the next start paints it before anything is loaded', () => {
      userThemes.list = [{ id: 'user:paper', def: mine }];
      showTheme('user:paper');
      expect(localStorage.getItem('mf-theme')).toBe('user:paper');
      userThemes.list = [];
      document.getElementById('mf-theme')?.remove();
      themeState.id = 'dusk';
      bootTheme();
      expect(themeState.id).toBe('user:paper');
      expect(bg()).toContain('#f4ecd8');
      showTheme('linen');
      expect(localStorage.getItem('mf-theme-def')).toBeNull();
    });
    it('ignores a remembered user theme that is damaged', () => {
      localStorage.setItem('mf-theme', 'user:paper');
      localStorage.setItem('mf-theme-def', '{"name":"x"}');
      bootTheme();
      expect(themeState.id).toBe('dusk');
    });
  });
});

describe('window backdrop (Mica tint, R119)', () => {
  it('follows the kind of the theme, and high contrast by its chrome colour', () => {
    expect(backdropIsDark(builtinTheme('graphite')!)).toBe(true);
    expect(backdropIsDark(builtinTheme('linen')!)).toBe(false);
    expect(backdropIsDark(builtinTheme('hc-dark')!)).toBe(true);
    expect(backdropIsDark(builtinTheme('hc-light')!)).toBe(false);
  });

  it('tells the window the app theme kind on every switch, not the system one, and never calls set_theme', async () => {
    const calls: Array<[string, unknown]> = [];
    mockIPC((cmd, args) => {
      calls.push([cmd, args]);
      return null;
    });
    // Start from another theme, then a light theme picked while the system is dark (the matchMedia stub says dark).
    showTheme('hc-dark');
    calls.length = 0;
    showTheme('linen');
    await vi.waitFor(() => expect(calls).toContainEqual(['window_backdrop_dark', { dark: false }]));
    calls.length = 0;
    showTheme('graphite');
    await vi.waitFor(() => expect(calls).toContainEqual(['window_backdrop_dark', { dark: true }]));
    expect(calls.some(([c]) => String(c).includes('set_theme'))).toBe(false);
    clearMocks();
  });
});

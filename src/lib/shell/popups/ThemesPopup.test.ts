import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { documents } from '../../state/documents.svelte';
import { defaultSettings, settings } from '../../state/settings.svelte';
import { BUILTIN_THEMES } from '../../theme/builtin';
import { generateTheme } from '../../theme/factory';
import { themeState } from '../../theme/sync.svelte';
import { userThemes } from '../../theme/userThemes.svelte';
import ThemesPopup from './ThemesPopup.svelte';

let patches: unknown[] = [];
let fail = false;
beforeEach(() => {
  patches = [];
  fail = false;
  Object.assign(settings, defaultSettings());
  themeState.id = 'dusk';
  themeState.systemDark = true;
  userThemes.list = [];
  documents.bar = null;
  mockIPC((cmd, args) => {
    if (cmd === 'settings_set') {
      if (fail) throw new Error('disk');
      patches.push((args as { patch: unknown }).patch);
      return defaultSettings();
    }
    return null;
  });
});
afterEach(() => {
  cleanup();
  clearMocks();
  document.getElementById('mf-theme')?.remove();
});

const tiles = () => screen.getAllByRole('radio');

describe('the theme gallery', () => {
  it('is a radio group with a tile for each theme, painted in its own colours', () => {
    render(ThemesPopup, { done: () => {} });
    expect(screen.getByRole('radiogroup', { name: 'Themes' })).toBeTruthy();
    expect(tiles()).toHaveLength(8);
    expect(screen.getByRole('radio', { name: 'Linen' })).toBeTruthy();
    const linen = BUILTIN_THEMES.find((t) => t.id === 'linen')!.def;
    const swatch = tiles().find((t) => t.dataset.theme === 'linen')!.querySelector<HTMLElement>('.swatch')!;
    expect(swatch.getAttribute('style')).toContain(linen.colors['--bg-editor']);
  });
  it('checks the theme that is showing, and that tile is the one in the tab order and focused', async () => {
    themeState.id = 'fjord';
    render(ThemesPopup, { done: () => {} });
    expect(tiles().filter((t) => t.getAttribute('aria-checked') === 'true').map((t) => t.dataset.theme)).toEqual(['fjord']);
    expect(tiles().filter((t) => t.tabIndex === 0).map((t) => t.dataset.theme)).toEqual(['fjord']);
    await Promise.resolve();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Fjord' }));
  });
  it('starts on the first tile when none is checked', async () => {
    themeState.id = 'custom-gone';
    render(ThemesPopup, { done: () => {} });
    expect(tiles()[0]!.tabIndex).toBe(0);
    await Promise.resolve();
    expect(document.activeElement).toBe(tiles()[0]);
  });
  it('moves with the arrow keys, Home and End, and the tab stop follows', async () => {
    render(ThemesPopup, { done: () => {} });
    await Promise.resolve();
    const key = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k });
    await key('ArrowRight');
    expect(document.activeElement).toBe(tiles()[1]);
    expect(tiles().filter((t) => t.tabIndex === 0)).toEqual([tiles()[1]]);
    await key('ArrowDown');
    expect(document.activeElement).toBe(tiles()[2]);
    await key('ArrowLeft');
    await key('ArrowUp');
    expect(document.activeElement).toBe(tiles()[0]);
    await key('ArrowUp');
    expect(document.activeElement).toBe(tiles()[7]);
    await key('Home');
    expect(document.activeElement).toBe(tiles()[0]);
    await key('End');
    expect(document.activeElement).toBe(tiles()[7]);
    await key('ArrowRight');
    expect(document.activeElement).toBe(tiles()[0]);
  });
  it('picking shows the theme at once, patches the settings and closes', async () => {
    let closed = false;
    render(ThemesPopup, { done: () => (closed = true) });
    await fireEvent.click(screen.getByRole('radio', { name: 'Graphite' }));
    // Before the settings call has come back.
    expect(themeState.id).toBe('graphite');
    expect(document.getElementById('mf-theme')?.textContent).toContain(BUILTIN_THEMES.find((t) => t.id === 'graphite')!.def.colors['--bg-editor']);
    await Promise.resolve();
    expect(patches.at(-1)).toEqual({ theme: { id: 'graphite', dark: 'graphite' } });
    expect(closed).toBe(true);
    expect(documents.bar).toBeNull();
  });
  it('a theme of the other kind than the system stops following it, and says so', async () => {
    render(ThemesPopup, { done: () => {} });
    await fireEvent.click(screen.getByRole('radio', { name: 'Linen' }));
    expect(themeState.id).toBe('linen');
    expect(patches.at(-1)).toEqual({ theme: { id: 'linen', followSystem: false } });
    expect(documents.bar?.message).toBe('Stopped following the system theme so Linen shows now.');
    expect(documents.bar?.tone).toBe('info');
  });
  it('picking a high contrast theme turns following the system off', async () => {
    render(ThemesPopup, { done: () => {} });
    await fireEvent.click(screen.getByRole('radio', { name: /High contrast dark/ }));
    expect(patches.at(-1)).toEqual({ theme: { id: 'hc-dark', followSystem: false } });
  });
  it('goes back to the theme that was showing when the settings cannot be saved, and says so', async () => {
    fail = true;
    render(ThemesPopup, { done: () => {} });
    await fireEvent.click(screen.getByRole('radio', { name: 'Graphite' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(themeState.id).toBe('dusk');
    expect(documents.bar?.message).toBe('Could not save the theme choice.');
  });
  it('a pick that fails after a later pick never overwrites it', async () => {
    let rejectA: (e: Error) => void = () => {};
    let calls = 0;
    clearMocks();
    mockIPC((cmd, args) => {
      if (cmd !== 'settings_set') return null;
      calls++;
      if (calls === 1) return new Promise((_, rej) => (rejectA = rej));
      patches.push((args as { patch: unknown }).patch);
      return defaultSettings();
    });
    render(ThemesPopup, { done: () => {} });
    await fireEvent.click(screen.getByRole('radio', { name: 'Graphite' }));
    cleanup();
    render(ThemesPopup, { done: () => {} });
    await fireEvent.click(screen.getByRole('radio', { name: 'Tidewater' }));
    expect(themeState.id).toBe('tidewater');
    rejectA(new Error('disk'));
    await new Promise((r) => setTimeout(r, 20));
    expect(themeState.id).toBe('tidewater');
    expect(documents.bar?.message).toBe('Could not save the theme choice.');
  });
});

describe('the gallery with user themes', () => {
  const rose = generateTheme({ kind: 'dark', accent: '#e0457b', name: 'Rose' });
  const paper = generateTheme({ kind: 'light', accent: '#3a5bd9', paper: '#f4ecd8', name: 'Paper' });
  beforeEach(() => {
    userThemes.list = [
      { id: 'user:paper', def: paper },
      { id: 'user:rose', def: rose },
    ];
  });
  it('lists them after the built-in themes, named as the user named them', () => {
    render(ThemesPopup, { done: () => {} });
    expect(tiles()).toHaveLength(10);
    expect(tiles().slice(8).map((t) => t.dataset.theme)).toEqual(['user:paper', 'user:rose']);
    expect(screen.getByRole('radio', { name: 'Rose' })).toBeTruthy();
    const swatch = screen.getByRole('radio', { name: 'Paper' }).querySelector<HTMLElement>('.swatch')!;
    expect(swatch.getAttribute('style')).toContain('#f4ecd8');
  });
  it('picking one shows it at once and saves the choice (a light one on a dark system stops following)', async () => {
    render(ThemesPopup, { done: () => {} });
    await fireEvent.click(screen.getByRole('radio', { name: 'Paper' }));
    expect(themeState.id).toBe('user:paper');
    expect(document.getElementById('mf-theme')?.textContent).toContain('#f4ecd8');
    await Promise.resolve();
    expect(patches.at(-1)).toEqual({ theme: { id: 'user:paper', followSystem: false } });
  });
  it('checks the user theme that is showing and moves onto it with the arrow keys', async () => {
    themeState.id = 'user:rose';
    render(ThemesPopup, { done: () => {} });
    expect(tiles().filter((t) => t.getAttribute('aria-checked') === 'true').map((t) => t.dataset.theme)).toEqual(['user:rose']);
    await Promise.resolve();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Rose' }));
    await fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tiles()[0]);
  });
});


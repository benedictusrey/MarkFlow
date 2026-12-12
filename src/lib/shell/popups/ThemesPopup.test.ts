import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_THEMES } from '../../theme/builtin';
import { themeState } from '../../theme/sync.svelte';
import { defaultSettings, settings } from '../../state/settings.svelte';
import ThemesPopup from './ThemesPopup.svelte';

let patches: unknown[] = [];
beforeEach(() => {
  patches = [];
  Object.assign(settings, defaultSettings());
  themeState.id = 'dusk';
  mockIPC((cmd, args) => {
    if (cmd === 'settings_set') {
      patches.push((args as { patch: unknown }).patch);
      return defaultSettings();
    }
    return null;
  });
});
afterEach(() => {
  cleanup();
  clearMocks();
});

describe('the theme gallery', () => {
  it('shows a tile for each theme, named and painted in its own colours', () => {
    render(ThemesPopup, { done: () => {} });
    const tiles = screen.getAllByRole('menuitemradio');
    expect(tiles).toHaveLength(8);
    expect(tiles.map((t) => t.getAttribute('aria-label') ?? t.textContent?.trim())).toContain('Linen');
    const linen = BUILTIN_THEMES.find((t) => t.id === 'linen')!.def;
    const swatch = tiles.find((t) => t.dataset.theme === 'linen')!.querySelector<HTMLElement>('.swatch')!;
    expect(swatch.getAttribute('style')).toContain(linen.colors['--bg-editor']);
  });
  it('checks the theme that is showing', () => {
    themeState.id = 'fjord';
    render(ThemesPopup, { done: () => {} });
    const checked = screen.getAllByRole('menuitemradio').filter((t) => t.getAttribute('aria-checked') === 'true');
    expect(checked.map((t) => t.dataset.theme)).toEqual(['fjord']);
  });
  it('picking a theme patches the settings and closes', async () => {
    let closed = false;
    render(ThemesPopup, { done: () => (closed = true) });
    await fireEvent.click(screen.getByRole('menuitemradio', { name: /Tidewater/ }));
    expect(patches.at(-1)).toEqual({ theme: { id: 'tidewater', dark: 'tidewater' } });
    expect(closed).toBe(true);
  });
  it('picking a high contrast theme turns following the system off', async () => {
    render(ThemesPopup, { done: () => {} });
    await fireEvent.click(screen.getByRole('menuitemradio', { name: /High contrast dark/ }));
    expect(patches.at(-1)).toEqual({ theme: { id: 'hc-dark', followSystem: false } });
  });
});

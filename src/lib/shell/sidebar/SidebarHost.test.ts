import { cleanup, render } from '@testing-library/svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { settings } from '../../state/settings.svelte';
import { loadSidebar } from './panels.svelte';
import SidebarHost from './SidebarHost.svelte';

afterEach(() => {
  cleanup();
  settings.ui.sidebar = { ...settings.ui.sidebar, open: false, panel: 'explorer' };
});

// The column came first and its contents a moment later: an empty strip pushed the page aside, then filled.
it('the column appears together with its contents', async () => {
  render(SidebarHost);
  let empty = 0;
  const watch = new MutationObserver(() => {
    const host = document.querySelector('.host');
    if (host && !host.querySelector('.explorer')) empty++;
  });
  watch.observe(document.body, { childList: true, subtree: true });
  settings.ui.sidebar = { ...settings.ui.sidebar, open: true, panel: 'explorer' };
  await vi.waitFor(() => expect(document.querySelector('.host .explorer')).not.toBeNull(), { timeout: 15_000 });
  watch.disconnect();
  expect(empty).toBe(0);
}, 20_000);

it('stays closed when it is closed again while it loads', async () => {
  render(SidebarHost);
  settings.ui.sidebar = { ...settings.ui.sidebar, open: true, panel: 'outline' };
  await Promise.resolve();
  settings.ui.sidebar = { ...settings.ui.sidebar, open: false, panel: 'outline' };
  // The panel it asked for is still on its way: the answer counts once it is here.
  await loadSidebar('outline');
  await new Promise((r) => setTimeout(r));
  expect(document.querySelector('.host')).toBeNull();
}, 20_000);

// The panel takes the keys as it mounts (Ctrl+Shift+E); an inert column refuses them, and they stayed in the editor.
it('a column that is opening can take the focus from its first moment', async () => {
  render(SidebarHost);
  const inert: boolean[] = [];
  const watch = new MutationObserver(() => {
    const host = document.querySelector<HTMLElement>('.host');
    if (host) inert.push(host.hasAttribute('inert') || host.inert === true);
  });
  watch.observe(document.body, { childList: true, subtree: true });
  settings.ui.sidebar = { ...settings.ui.sidebar, open: true, panel: 'explorer' };
  await vi.waitFor(() => expect(inert.length).toBeGreaterThan(0), { timeout: 15_000 });
  watch.disconnect();
  expect(inert[0]).toBe(false);
}, 20_000);

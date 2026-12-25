import { cleanup, render } from '@testing-library/svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { settings } from '../../state/settings.svelte';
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
  await new Promise((r) => setTimeout(r, 50));
  expect(document.querySelector('.host')).toBeNull();
});

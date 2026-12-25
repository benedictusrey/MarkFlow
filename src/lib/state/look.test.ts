import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { registerViewCommands } from '../commands/builtin/view';
import { execute, get } from '../commands/registry';
import Preview from '../reader/Preview.svelte';
import SidebarHost from '../shell/sidebar/SidebarHost.svelte';
import { mockBackend } from '../shell/backstage/testSupport';
import { loadSidebar } from '../shell/sidebar/panels.svelte';
import { defaultSettings, settings } from './settings.svelte';
import { ui } from './ui.svelte';

let off: () => void;
beforeEach(() => {
  mockBackend({ render_markdown: () => ({ html: '<p>x</p>', headings: [], hasMath: false, hasMermaid: false, frontMatter: null }) });
  off = registerViewCommands();
});
afterEach(() => {
  cleanup();
  off();
  clearMocks();
  Object.assign(settings, defaultSettings());
  Object.assign(ui, { mode: 'markdown', split: false });
});

it('the page follows its settings, and a number outside the limits is brought inside them', () => {
  settings.preview = { ...settings.preview, fontSize: 99, lineHeight: 0, width: 'wide', justify: true, page: true };
  const { container } = render(Preview, { text: 'x', path: null, docId: 'a' });
  const page = container.querySelector<HTMLElement>('.mf-preview')!;
  expect(page.style.getPropertyValue('--preview-size')).toBe('28px');
  expect(page.style.getPropertyValue('--preview-leading')).toBe('1.3');
  expect(page.style.getPropertyValue('--preview-measure')).toBe('96ch');
  expect(page.className).toMatch(/justify.*page/);
});

it('zoom changes the text that is showing: the preview on its own, else the editor', async () => {
  await execute('view.zoomIn');
  expect([settings.editor.fontSize, settings.preview.fontSize]).toEqual([18, 17]);
  ui.mode = 'preview';
  await execute('view.zoomIn');
  expect([settings.editor.fontSize, settings.preview.fontSize]).toEqual([18, 19]);
  await execute('view.zoomReset');
  expect(settings.preview.fontSize).toBe(17);
});

it('a page width is one of a set, and Page view turns on and off', async () => {
  await execute('view.width.narrow');
  expect(get('view.width.narrow')!.checked!({} as never)).toBe(true);
  expect(get('view.width.normal')!.checked!({} as never)).toBe(false);
  await execute('view.pageView');
  expect(settings.preview.page).toBe(true);
});

it('the sidebar is resized from the keyboard within its limits, mirrored on the right', async () => {
  settings.ui.sidebar = { open: true, panel: 'explorer', width: 240, side: 'left' };
  await loadSidebar('explorer');
  render(SidebarHost);
  const grip = await screen.findByRole('separator');
  await fireEvent.keyDown(grip, { key: 'ArrowRight' });
  expect(settings.ui.sidebar.width).toBe(256);
  settings.ui.sidebar.side = 'right';
  await fireEvent.keyDown(grip, { key: 'ArrowRight' });
  expect(settings.ui.sidebar.width).toBe(240);
  await fireEvent.keyDown(grip, { key: 'End' });
  expect(settings.ui.sidebar.width).toBe(480);
}, 20_000);

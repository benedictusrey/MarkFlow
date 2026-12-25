// The sidebar: shown or hidden, and which of its three panels is up. Both are kept in the settings.
import { invoke } from '@tauri-apps/api/core';
import { clamp, SIDEBAR_WIDTH } from './look';
import { settings, type SidebarPanel } from './settings.svelte';

export const sidebar = $state({
  /** Bumped when a command wants the keys to go into the panel (the panel looks at it and takes the focus). */
  focusToken: 0,
  focusPanel: 'explorer' as SidebarPanel,
  /** The panel that was asked to take the keys and has not yet (it may still be loading). */
  pending: null as SidebarPanel | null,
  /** A command asked the Explorer for an inline new file or folder. */
  entryRequest: null as { mode: 'file' | 'folder' } | null,
});

export const isSidebarOpen = (): boolean => settings.ui.sidebar.open;
export const sidebarPanel = (): SidebarPanel => settings.ui.sidebar.panel;

function persist(): void {
  const { open, panel } = settings.ui.sidebar;
  // Written without taking the reply back: the panel on screen is already what was asked for.
  void invoke('settings_set', { patch: { ui: { sidebar: { open, panel } } } }).catch(() => {});
}

/** Show the sidebar on `panel`; with `focus` the keys go into the panel. */
export function showPanel(panel: SidebarPanel, focus = true): void {
  settings.ui.sidebar = { ...settings.ui.sidebar, open: true, panel };
  if (focus) {
    sidebar.focusPanel = panel;
    sidebar.pending = panel;
    sidebar.focusToken++;
  }
  persist();
}

/** The width in pixels; written down when the change is over (`keep`). */
export function setSidebarWidth(px: number, keep = true): void {
  const width = Math.round(clamp(px, SIDEBAR_WIDTH.min, SIDEBAR_WIDTH.max));
  settings.ui.sidebar.width = width;
  if (keep) void invoke('settings_set', { patch: { ui: { sidebar: { width } } } }).catch(() => {});
}

export function hideSidebar(): void {
  if (!settings.ui.sidebar.open) return;
  settings.ui.sidebar = { ...settings.ui.sidebar, open: false };
  persist();
}

/** The command behaviour: a second press on the panel that is up closes the sidebar. */
export function togglePanel(panel: SidebarPanel): void {
  if (settings.ui.sidebar.open && settings.ui.sidebar.panel === panel) hideSidebar();
  else showPanel(panel);
}

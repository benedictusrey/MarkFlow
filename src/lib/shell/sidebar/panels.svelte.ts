// The sidebar and its panels are fetched when first needed. What asks for one waits until it is here, so a column or
// a panel never appears empty first and fills in a moment later.
import type { Component } from 'svelte';
import type { SidebarPanel } from '../../state/settings.svelte';

const sources: Record<SidebarPanel | 'frame', () => Promise<{ default: Component }>> = {
  frame: () => import('./Sidebar.svelte'),
  explorer: () => import('./Explorer.svelte'),
  outline: () => import('./Outline.svelte'),
  search: () => import('./SearchPanel.svelte'),
  review: () => import('./ReviewPanel.svelte'),
  assist: () => import('./AskPanel.svelte'),
};

let shown: Partial<Record<SidebarPanel | 'frame', Component>> = $state.raw({});

export const panelOf = (id: SidebarPanel | 'frame'): Component | undefined => shown[id];

export async function loadPanel(id: SidebarPanel | 'frame'): Promise<void> {
  if (shown[id]) return;
  const m = await sources[id]();
  shown = { ...shown, [id]: m.default };
}

/** The sidebar as it will first be seen: its frame and the panel it opens on. */
export const loadSidebar = (panel: SidebarPanel): Promise<unknown> => Promise.all([loadPanel('frame'), loadPanel(panel)]);

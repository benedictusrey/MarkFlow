// From the tab definitions to what is on screen: only the items whose command is registered (and shown), the
// groups and tabs that still have something in them, and the contextual tabs whose element the caret is in.
import { get, getContext as commandContext } from '../../commands/registry';
import type { EditorContext } from '../../editor/context';
import { componentFor, galleryFor } from './state.svelte';
import type { RibbonGroupDef, RibbonItemDef, RibbonTabDef } from './types';

export type ResolvedGroup = RibbonGroupDef;
export interface ResolvedTab extends RibbonTabDef {
  groups: ResolvedGroup[];
}

const reported = new Set<string>();
function missing(id: string): void {
  // Task 13 and later register the rest; until then the omission is only worth a line in the console of a dev build.
  if (import.meta.env?.DEV && !reported.has(id)) {
    reported.add(id);
    console.debug(`[ribbon] command not registered, item left out: ${id}`);
  }
}

function present(id: string): boolean {
  const cmd = get(id);
  if (!cmd) {
    missing(id);
    return false;
  }
  return !cmd.when || cmd.when(commandContext());
}

function resolveItem(item: RibbonItemDef): RibbonItemDef | null {
  switch (item.kind) {
    case 'button':
      return present(item.command) ? item : null;
    case 'split': {
      if (!present(item.command)) return null;
      const menu = item.menu.filter(present);
      return menu.length ? { ...item, menu } : { kind: 'button', command: item.command, size: item.size, keyTip: item.keyTip };
    }
    case 'dropdown': {
      const items = item.items.filter(present);
      return items.length ? { ...item, items } : null;
    }
    case 'gallery':
      return galleryFor(item.source) ? item : null;
    case 'custom':
      return componentFor(item.component) ? item : null;
  }
}

export function resolveTabs(defs: readonly RibbonTabDef[], ctx: EditorContext): ResolvedTab[] {
  const out: ResolvedTab[] = [];
  for (const tab of defs) {
    if (tab.contextual && !tab.contextual(ctx)) continue;
    const groups: ResolvedGroup[] = [];
    for (const g of tab.groups) {
      const items = g.items.map(resolveItem).filter((i): i is RibbonItemDef => i !== null);
      if (items.length) groups.push({ ...g, items });
    }
    if (groups.length) out.push({ ...tab, groups });
  }
  return out;
}

/** What the layout of a tab depends on: when this is unchanged, the measured widths still hold. */
export function signature(tab: ResolvedTab): string {
  return `${tab.id}|${tab.groups.map((g) => `${g.id}:${g.items.map((i) => (i.kind === 'button' || i.kind === 'split' ? `${i.kind}${i.command}${i.size ?? ''}` : i.kind === 'dropdown' ? `d${i.label}${i.items.length}` : i.kind === 'gallery' ? `g${i.source}` : `c${i.component}`)).join(',')}`).join(';')}`;
}

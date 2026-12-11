// Switching the ribbon between Classic, Simplified and Auto-hide, and Ctrl+F1 which collapses and restores it.
import { update, settings, type RibbonMode } from '../../state/settings.svelte';
import { ribbon } from './state.svelte';

/** The mode to come back to when Auto-hide is turned off again. */
let before: Exclude<RibbonMode, 'autoHide'> = 'classic';

export function ribbonMode(): RibbonMode {
  return settings.ui.ribbonMode;
}

export function setRibbonMode(mode: RibbonMode): void {
  const now = settings.ui.ribbonMode;
  if (mode === now) return;
  if (now !== 'autoHide') before = now;
  settings.ui.ribbonMode = mode;
  ribbon.open = false;
  // Persisted in the background; a failed write only means the choice is not remembered.
  void update({ ui: { ribbonMode: mode } }).catch(() => {});
}

/** Ctrl+F1: Auto-hide on, or back to the mode that was showing before it. */
export function toggleRibbonCollapse(): void {
  setRibbonMode(settings.ui.ribbonMode === 'autoHide' ? before : 'autoHide');
}

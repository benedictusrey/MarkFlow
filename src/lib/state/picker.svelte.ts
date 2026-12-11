// The command palette and quick open: one of them is up at a time.
import { invoke } from '@tauri-apps/api/core';
import { settings } from './settings.svelte';

export type PickerKind = 'palette' | 'quick';

export const picker = $state({ kind: null as PickerKind | null });

export const openPicker = (kind: PickerKind): void => {
  picker.kind = kind;
};
export const closePicker = (): void => {
  picker.kind = null;
};

export const RECENT_COMMANDS = 20;

/** Note a command the palette ran: it goes to the front of the list of the last 20. */
export function noteCommandRun(id: string): void {
  const next = [id, ...settings.ui.recentCommands.filter((x) => x !== id)].slice(0, RECENT_COMMANDS);
  settings.ui.recentCommands = next;
  void invoke('settings_set', { patch: { ui: { recentCommands: next } } }).catch(() => {});
}

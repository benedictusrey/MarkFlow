import { invoke } from '@tauri-apps/api/core';

export type RibbonMode = 'classic' | 'simplified' | 'autoHide';
export type Autosave = 'off' | 'afterDelay' | 'onFocusChange';
export type PreviewFont = 'sans' | 'serif';
export type Intensity = 'off' | 'quiet' | 'helpful';

/** Mirrors the Rust `Settings` schema (src-tauri/src/settings.rs), version 1. */
export interface Settings {
  version: number;
  theme: { id: string; followSystem: boolean };
  editor: { fontSize: number; lineHeight: number; readableWidth: boolean; wordWrap: boolean; lineNumbers: boolean };
  ui: { ribbonMode: RibbonMode; /** Quick Access Toolbar: command ids, in order. */ qat: string[] };
  files: { autosave: Autosave };
  suggestions: { intensity: Intensity };
  preview: { font: PreviewFont };
  appearance: { /** Mica backdrop behind the title bar on Windows 11. */ mica: boolean; /** Show the Snap Layouts flyout when resting on the maximise button. */ snapHover: boolean };
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export function defaultSettings(): Settings {
  return {
    version: 1,
    theme: { id: 'dusk', followSystem: true },
    editor: { fontSize: 16, lineHeight: 1.65, readableWidth: true, wordWrap: true, lineNumbers: false },
    ui: { ribbonMode: 'classic', qat: ['file.save', 'edit.undo', 'edit.redo'] },
    files: { autosave: 'off' },
    suggestions: { intensity: 'quiet' },
    preview: { font: 'sans' },
    appearance: { mica: true, snapHover: true },
  };
}

export const settings: Settings = $state(defaultSettings());

function replace(next: Settings) {
  Object.assign(settings, next);
}

export async function loadSettings(): Promise<void> {
  replace(await invoke<Settings>('settings_get'));
}

/** Deep-merge `patch` into the stored settings; a `null` value resets that key to its default. */
export async function update(patch: DeepPartial<Settings> | Record<string, unknown>): Promise<void> {
  replace(await invoke<Settings>('settings_set', { patch }));
}

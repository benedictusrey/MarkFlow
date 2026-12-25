import { invoke } from '@tauri-apps/api/core';
import { setKeyOverrides } from '../commands/keymap';
import type { Profile } from '../ai/api';

export type RibbonMode = 'classic' | 'simplified' | 'autoHide';
export type PreviewFont = 'sans' | 'serif';
export type SidebarPanel = 'explorer' | 'outline' | 'search' | 'review' | 'assist';
export type EditorFont = 'mono' | 'system' | 'sans' | 'serif';
export type PageWidth = 'narrow' | 'normal' | 'wide' | 'full';
export type Density = 'compact' | 'normal' | 'comfortable';
export type Autosave = 'off' | 'afterDelay' | 'onFocusChange';
export interface QuickPart {
  name: string;
  text: string;
}
export type Intensity = 'off' | 'quiet' | 'helpful';

/** Mirrors the Rust `Settings` schema (src-tauri/src/settings.rs), version 1. */
export interface Settings {
  version: number;
  theme: { id: string; followSystem: boolean; /** The theme used while the system is dark and following it. */ dark: string; /** The theme used while the system is light and following it. */ light: string };
  editor: {
    font: EditorFont;
    fontSize: number;
    lineHeight: number;
    readableWidth: boolean;
    wordWrap: boolean;
    lineNumbers: boolean;
    /** Markdown syntax marks stay visible all the time, not only around the caret. */
    syntaxMarks: boolean;
    /** Everything but the paragraph being written is dimmed. */
    focusMode: boolean;
    /** The caret line stays in the middle of the window. */
    typewriter: boolean;
  };
  ui: { ribbonMode: RibbonMode; /** Quick Access Toolbar: command ids, in order. */ qat: string[]; /** One-time hints already shown. */ hintsSeen: string[]; sidebar: { open: boolean; panel: SidebarPanel; /** Pixels. */ width: number; side: 'left' | 'right' }; /** Commands run from the palette, newest first (at most 20). */ recentCommands: string[]; /** Width of the editor in split view, percent. */ splitPct: number };
  suggestions: {
    intensity: Intensity;
    /** The Review tab's Spelling switch; spelling shows only while this and `kinds.spelling` are both on. */
    spelling: boolean;
    /** Rules turned off everywhere (ids such as `hygiene.trailing-spaces`). */
    disabledRules: string[];
    /** Each kind of suggestion on or off; the intensity decides which may run at all. */
    kinds: { spelling: boolean; style: boolean; hygiene: boolean; completions: boolean; ai: boolean };
    /** The language spelling is checked in: a tag such as `en-US`, or `auto` (the language of the account when the system can check it). */
    spellingLanguage: string;
  };
  preview: { font: PreviewFont; /** Load http and https images in the preview and the editor. */ remoteImages: boolean; fontSize: number; lineHeight: number; width: PageWidth; justify: boolean; /** The text on a sheet of paper. */ page: boolean };
  appearance: { /** Mica backdrop behind the title bar on Windows 11. */ mica: boolean; /** Show the Snap Layouts flyout when resting on the maximise button. */ snapHover: boolean; /** Size of everything around the page. */ density: Density };
  /** Shortcuts the user changed: command id to its chords; an empty list means no shortcut. */
  keys: { overrides: Record<string, string[]> };
  /** AI providers. Keys are never here (they are in the system keychain); the profiles are written through the `ai_*` commands. */
  ai: { quickProfile: string | null; qualityProfile: string | null; profiles: Profile[]; /** Origins (`https://host`) the user agreed to send text to, after seeing exactly what goes. */ acknowledged: string[] };
  /** Update checks (R136): off until the user turns them on. */
  updates: { /** Look for a new version each time MarkFlow starts. */ checkOnStart: boolean };
  /** How pasted and dropped images are named in `assets/` (A10): `<doc-name>` and date/time tokens such as `<yyyyMMdd-HHmmss>`. */
  files: { imageName: string; autosave: Autosave };
  general: { onStart: 'session' | 'empty'; /** The view a file opened from the disk is shown in. */ openIn: 'markdown' | 'preview' };
  explorer: { sort: 'name' | 'newest'; favourites: string[] };
  writing: { /** Word goal by document path. */ goals: Record<string, number>; quickParts: QuickPart[] };
}

/** The A10 image name pattern (the Rust `DEFAULT_IMAGE_NAME`). */
export const DEFAULT_IMAGE_NAME = '<doc-name>-<yyyyMMdd-HHmmss>.png';

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export function defaultSettings(): Settings {
  return {
    version: 1,
    theme: { id: 'dusk', followSystem: true, dark: 'dusk', light: 'dawn' },
    editor: { font: 'mono', fontSize: 16, lineHeight: 1.65, readableWidth: true, wordWrap: true, lineNumbers: false, syntaxMarks: false, focusMode: false, typewriter: false },
    ui: { ribbonMode: 'classic', qat: ['file.save', 'edit.undo', 'edit.redo'], hintsSeen: [], sidebar: { open: false, panel: 'explorer', width: 240, side: 'left' }, recentCommands: [], splitPct: 50 },
    suggestions: { intensity: 'quiet', spelling: true, disabledRules: [], kinds: { spelling: true, style: true, hygiene: true, completions: true, ai: true }, spellingLanguage: 'auto' },
    preview: { font: 'sans', remoteImages: true, fontSize: 17, lineHeight: 1.7, width: 'normal', justify: false, page: false },
    appearance: { mica: true, snapHover: true, density: 'normal' },
    keys: { overrides: {} },
    ai: { quickProfile: null, qualityProfile: null, profiles: [], acknowledged: [] },
    updates: { checkOnStart: false },
    files: { imageName: DEFAULT_IMAGE_NAME, autosave: 'off' },
    general: { onStart: 'session', openIn: 'markdown' },
    explorer: { sort: 'name', favourites: [] },
    writing: { goals: {}, quickParts: [] },
  };
}

export const settings: Settings = $state(defaultSettings());

function replace(next: Settings) {
  // Settings that came from the backend are the real ones: whoever waited for them can go on.
  settingsLoad.done = true;
  // The shortcuts take effect as soon as the settings are known, wherever they came from.
  setKeyOverrides(next.keys?.overrides ?? {});
  Object.assign(settings, next);
}

/** Whether the saved settings have been read (or could not be) yet: before that the settings are only defaults. */
export const settingsLoad = $state({ done: false });
export const markSettingsLoaded = (): void => void (settingsLoad.done = true);
export const resetSettingsLoaded = (): void => void (settingsLoad.done = false);

/** Read the saved settings. When they cannot be read the flag stays off, so what was drawn from memory (the theme) stays. */
export async function loadSettings(): Promise<void> {
  replace(await invoke<Settings>('settings_get'));
}

/** Deep-merge `patch` into the stored settings; a `null` value resets that key to its default. */
export async function update(patch: DeepPartial<Settings> | Record<string, unknown>): Promise<void> {
  replace(await invoke<Settings>('settings_set', { patch }));
}

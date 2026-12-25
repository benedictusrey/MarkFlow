// Window-level view state. Lives in memory only: the app always opens in Markdown.

export type Mode = 'markdown' | 'preview';
export type PopupKind = 'table' | 'codeLanguage' | 'headings' | 'symbols' | 'emoji' | 'themes' | 'quickParts';
/** A small panel opened by a command and drawn by the shell next to the button that opened it. */
export interface Popup {
  kind: PopupKind;
  /** The language picker: pick the language of an existing fence instead of starting a new block. */
  forFence?: boolean;
}
export interface InputField {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
}
/** A bar under the tabs asking for one or two short values. */
export interface InputBarSpec {
  kind: string;
  title: string;
  submitLabel: string;
  fields: InputField[];
  /** What is wrong with the values, or null. */
  validate?: (values: Record<string, string>) => string | null;
  submit: (values: Record<string, string>) => void | Promise<void>;
}
export type DialogKind = 'guide' | 'shortcuts' | 'whatsnew' | 'privacy' | 'themeStudio';
export type StatusMenu = 'stats' | 'encoding' | 'eol' | 'language';
/** What made the change: the shortcut (no slide, focus follows), a click or command (focus follows), or the arrow keys on the switch (focus stays on it). */
export type Source = 'shortcut' | 'pointer' | 'keyboard-radio';

export const SPLIT_MIN = 30;
export const SPLIT_MAX = 70;

export const ui = $state({
  mode: 'markdown' as Mode,
  /** Editor and preview side by side. */
  split: false,
  /** The editor is read-only. */
  locked: false,
  /** The last mode change came from the shortcut: the switch shows it without sliding. */
  instant: false,
  source: 'pointer' as Source,
  /** Width of the editor pane in split view, percent. */
  splitPct: 50,
  /** Source line a change of mode should put the caret on (a double click in the preview). */
  caretLine: null as number | null,
  /** The Go to line bar is open. */
  gotoLine: false,
  /** The status bar menu or popover that is open. */
  statusMenu: null as StatusMenu | null,
  /** The Mica backdrop is showing behind the title bar. */
  mica: false,
  /** Zen: title bar, ribbon, tabs and status bar are hidden. */
  zen: false,
  /** The panel a command opened (table size, language, headings, symbols, emoji). */
  popup: null as Popup | null,
  /** The bar asking for a value (image address, alt text, link). */
  inputBar: null as InputBarSpec | null,
  /** The dialog that is open (Help). */
  dialog: null as DialogKind | null,
  /** Code blocks wrap long lines (off: they scroll sideways). */
  codeWrap: true,
});

/** What had the focus when a dialog was asked for. The page goes inert at once and drops the focus, and a lazy dialog mounts after that. */
let dialogOpener: HTMLElement | null = null;

/** Open a dialog, noting the element that had the focus so the dialog can give it back when it closes. */
export function openDialog(kind: DialogKind): void {
  const at = document.activeElement;
  dialogOpener = at instanceof HTMLElement && at !== document.body && !at.closest('[inert]') ? at : null;
  ui.dialog = kind;
}

/** The element noted by `openDialog`, once. */
export function takeDialogOpener(): HTMLElement | null {
  const el = dialogOpener;
  dialogOpener = null;
  return el;
}

export function openPopup(kind: PopupKind, opts: { forFence?: boolean } = {}): void {
  ui.popup = { kind, ...opts };
}

/** Ask for a value in the bar; submitting it closes the bar first. */
export function openInputBar(spec: InputBarSpec): void {
  ui.inputBar = {
    ...spec,
    submit: async (values) => {
      ui.inputBar = null;
      await spec.submit(values);
    },
  };
}

export function setMode(mode: Mode, source: Source = 'pointer'): void {
  ui.source = source;
  ui.instant = source === 'shortcut';
  ui.mode = mode;
}

export function toggleMode(source: Source = 'pointer'): void {
  setMode(ui.mode === 'markdown' ? 'preview' : 'markdown', source);
}

export function setSplit(on: boolean): void {
  ui.split = on;
}

export function setSplitPct(pct: number): void {
  ui.splitPct = Math.round(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, pct)) * 10) / 10;
}

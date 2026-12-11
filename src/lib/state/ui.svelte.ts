// Window-level view state. Lives in memory only: the app always opens in Markdown.

export type Mode = 'markdown' | 'preview';
export type StatusMenu = 'stats' | 'encoding' | 'eol';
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
});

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

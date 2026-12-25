// Typed wrappers for every backend command and window call the front end makes.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';

export type DocErrorKind =
  | 'NotFound'
  | 'PermissionDenied'
  | 'ReadOnly'
  | 'Locked'
  | 'DiskFull'
  | 'InvalidEncoding'
  | 'UnsupportedImage'
  | 'ImageTooLarge'
  | 'Io'
  /** A save could not put the original file back: it is kept at `backup` (F5). */
  | 'OriginalKept'
  /** The file changed on disk since it was loaded or last saved (F10): nothing was written. */
  | 'ChangedOnDisk'
  /** The path did not come from a dialog, a drop, the command line, the recent list or an open folder (R131). */
  | 'PathNotGranted';
export interface DocErrorInfo {
  kind: DocErrorKind;
  message: string;
  /** `OriginalKept`: where the original file is now. */
  backup?: string;
}

/** Normalise whatever a failed invoke rejected with into `{ kind, message }`. */
export function asDocError(e: unknown): DocErrorInfo {
  if (e && typeof e === 'object' && 'kind' in e) {
    const o = e as { kind: unknown; message?: unknown; backup?: unknown };
    const info: DocErrorInfo = { kind: String(o.kind) as DocErrorKind, message: String(o.message ?? '') };
    if (typeof o.backup === 'string') info.backup = o.backup;
    return info;
  }
  return { kind: 'Io', message: typeof e === 'string' ? e : e instanceof Error ? e.message : String(e) };
}

export type Eol = 'lf' | 'crlf' | 'cr';

export interface LoadedDoc {
  path: string;
  text: string;
  encoding: string;
  bom: boolean;
  eol: Eol;
  mixedEol: boolean;
  lossy: boolean;
  mtime: number;
  /** Opened through a link of another document's preview: MarkFlow may read it, not write it, so Save goes to Save as (R138). */
  linkOnly: boolean;
}

export interface SaveInfo {
  mtime: number;
  size: number;
}

export interface RecentEntry {
  path: string;
  pinned: boolean;
  lastOpened: number;
  exists: boolean;
}
export interface Recent {
  files: RecentEntry[];
  folders: RecentEntry[];
}

export const docOpen = (path: string) => invoke<LoadedDoc>('doc_open', { path });
/** Read a file again as the chosen encoding, whatever its bytes look like. Nothing is written. */
export const docReopen = (path: string, encoding: string) => invoke<LoadedDoc>('doc_reopen', { path, encoding });
/** With `expectedMtime` (ms) the save is refused with `ChangedOnDisk` when the file's timestamp differs (F10). */
export const docSave = (path: string, text: string, encoding: string, bom: boolean, eol: Eol, expectedMtime: number | null = null, auto = false) =>
  invoke<SaveInfo>('doc_save', { path, text, encoding, bom, eol, expectedMtime, ...(auto && { auto }) });

/** The text of a Word document as Markdown; the file is only read. */
export const docxOpen = (path: string) => invoke<{ text: string; pictures: number }>('docx_open', { path });

/** What was open last time (paths only). */
export interface Session {
  files: Array<{ path: string; pinned: boolean }>;
  active: string | null;
  folder: string | null;
}
export const sessionGet = () => invoke<Session>('session_get');
export const sessionSet = (session: Session) => invoke<void>('session_set', { session });
/** Show a file or folder in the system's file manager. */
export const pathReveal = (path: string) => invoke<void>('path_reveal', { path });

export const recentList = () => invoke<Recent>('recent_list');
export const recentAdd = (path: string, kind: 'file' | 'folder') => invoke<void>('recent_add', { path, kind });
export const recentPin = (path: string, pinned: boolean) => invoke<void>('recent_pin', { path, pinned });
export const recentRemove = (path: string) => invoke<void>('recent_remove', { path });

export const dialogOpen = (kind: 'file' | 'image' | 'folder', multiple: boolean) => invoke<string[]>('dialog_open', { kind, multiple });
export const dialogSave = (defaultName: string, defaultDir: string | null) =>
  invoke<string | null>('dialog_save', { defaultName, defaultDir });

export const startupPaths = () => invoke<string[]>('startup_paths');

/** A Jump List task: New document or Open…. */
export type JumpTask = 'new' | 'open';
/** The task this launch was started with, if any. */
export const startupTask = () => invoke<JumpTask | null>('startup_task');
export const JUMP_TASK_EVENT = 'app://jump-task';
/** A second launch from a Jump List task. */
export const onJumpTask = (fn: (task: JumpTask) => void) => listen<JumpTask>(JUMP_TASK_EVENT, (e) => fn(e.payload));

export const OPEN_PATHS_EVENT = 'app://open-paths';
export const onOpenPaths = (fn: (paths: string[]) => void) => listen<string[]>(OPEN_PATHS_EVENT, (e) => fn(e.payload));

/** Files dropped onto the window; `at` is where, in CSS pixels of the window. */
export const onFilesDropped = (fn: (paths: string[], at?: { x: number; y: number }) => void) =>
  getCurrentWebview().onDragDropEvent((e) => {
    if (e.payload.type !== 'drop') return;
    const p = e.payload.position;
    const scale = window.devicePixelRatio || 1;
    fn(e.payload.paths, p ? { x: p.x / scale, y: p.y / scale } : undefined);
  });

/** Clipboard HTML as Markdown; an empty string when there is nothing worth converting. */
export const htmlToMarkdown = (html: string) => invoke<string>('html_to_markdown', { html });
/** Save image bytes in the `assets/` folder beside the document; resolves to the path relative to it. */
export const imageSave = (docPath: string, bytes: Uint8Array) =>
  invoke<string>('image_save', bytes, { headers: { 'x-doc-path': encodeURIComponent(docPath) } });
/** Copy an image file the user just dropped on the window into the `assets/` folder beside the document; resolves to the relative path. */
export const imageImport = (docPath: string, source: string) => invoke<string>('image_import', { docPath, source });

/** Save the picture on the clipboard beside the document; the relative path, or null when the clipboard holds none. */
export const clipboardImageSave = (docPath: string) => invoke<string | null>('clipboard_image_save', { docPath });
/** Does a relative link target exist beside the document? */
export const localExists = (docPath: string, target: string) => invoke<boolean>('local_exists', { docPath, target });
/** Open (or reveal in Explorer) an image that lies in the document's folder. */
export const localOpen = (docPath: string, target: string, reveal: boolean) => invoke<void>('local_open', { docPath, target, reveal });

/** Run `fn` on a window close request; the close is held until `fn` resolves to true. */
export const onCloseRequested = (fn: () => Promise<boolean>) =>
  getCurrentWindow().onCloseRequested(async (e) => {
    e.preventDefault();
    if (await fn()) await getCurrentWindow().destroy();
  });

export const closeWindow = () => getCurrentWindow().destroy();

// ---- Window chrome (the title bar draws its own buttons) ---------------------------------------------

/** Run a window call; outside the Tauri shell (unit tests, plain browser) there is no window to act on. */
async function windowCall<T>(fn: (w: ReturnType<typeof getCurrentWindow>) => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn(getCurrentWindow());
  } catch {
    return fallback;
  }
}
/** Full screen on or off; resolves to whether the window is full screen now. */
export const toggleFullscreen = () =>
  windowCall(async (w) => {
    const next = !(await w.isFullscreen());
    await w.setFullscreen(next);
    return next;
  }, false);
export const minimizeWindow = () => windowCall((w) => w.minimize(), undefined);
export const toggleMaximizeWindow = () => windowCall((w) => w.toggleMaximize(), undefined);
/** Ask the window to close: the unsaved-work questions run first, as for any other close. */
export const requestCloseWindow = () => windowCall((w) => w.close(), undefined);
export const isWindowMaximized = () => windowCall((w) => w.isMaximized(), false);
/** Called after every resize or maximise; returns a function that stops listening. */
export async function onWindowResized(fn: () => void): Promise<() => void> {
  try {
    return await getCurrentWindow().onResized(fn);
  } catch {
    return () => {};
  }
}
/** The Windows 11 build number, 0 on anything older or elsewhere. */
export const windows11Build = () => invoke<number>('windows_11_build').catch(() => 0);
/** Turn the Mica backdrop on or off; resolves to whether it is showing. */
/** Dark or light window backdrop (Mica tint, frame) for the app theme; the webview's colour scheme is not touched. */
export const setWindowBackdropDark = (dark: boolean) => invoke<boolean>('window_backdrop_dark', { dark }).catch(() => false);
/** The page holds the document and is painted: the window, kept out of sight until now, is shown. */
export const windowReady = () => invoke<void>('window_ready').catch(() => {});
export const setWindowMica = (enabled: boolean) => invoke<boolean>('window_mica', { enabled }).catch(() => false);
/** Whether Windows 11 wants the Snap Layouts flyout on the maximise button (its own setting for it is on). */
export const snapFlyoutEnabled = () => invoke<boolean>('snap_flyout_enabled').catch(() => false);
/**
 * Ask the helper to show the Snap Layouts flyout. It presses Win+Z on its own, so the caller makes sure this
 * window already has the focus; this never moves it.
 */
export const showSnapLayouts = () => invoke<void>('plugin:decorum|show_snap_overlay').catch(() => {});

export async function setWindowTitle(title: string): Promise<void> {
  try {
    await getCurrentWindow().setTitle(title);
  } catch {
    // Outside the Tauri shell (unit tests, plain browser) there is no native window.
  }
}

export interface SnapshotDoc {
  id: string;
  path: string | null;
  name: string;
  text: string;
  encoding: string;
  bom: boolean;
  eol: Eol;
  savedMtime: number | null;
}
export interface DiffLine {
  kind: 'same' | 'add' | 'del';
  text: string;
}
export interface HistoryEntry {
  id: string;
  savedAt: number;
  size: number;
}
export interface HistoryDoc extends HistoryEntry {
  text: string;
}

/** Replace the set of files the backend watches for outside changes. */
export const watchSet = (paths: string[]) => invoke<void>('watch_set', { paths });
export const CHANGED_EVENT = 'doc://changed';
export interface DocChange {
  path: string;
  kind: 'modified' | 'deleted';
}
export const onDocChanged = (fn: (c: DocChange) => void) => listen<DocChange>(CHANGED_EVENT, (e) => fn(e.payload));

export const recoveryPush = (docs: SnapshotDoc[]) => invoke<void>('recovery_push', { docs });
export const recoveryFlush = () => invoke<void>('recovery_flush');
export const recoveryList = () => invoke<SnapshotDoc[]>('recovery_list');
export const recoveryClear = () => invoke<void>('recovery_clear');

export const historyList = (path: string) => invoke<HistoryEntry[]>('history_list', { path });
export const historyRead = (id: string) => invoke<HistoryDoc>('history_read', { id });
export const diffLines = (oldText: string, newText: string) => invoke<DiffLine[]>('diff_lines', { old: oldText, new: newText });

/** True while Windows is shutting down, restarting or signing out. */
export const sessionEnding = () => invoke<boolean>('session_ending');

/** Mirrors the Rust `RenderOpts` (src-tauri/src/render/markdown.rs). */
export interface RenderOpts {
  sourcepos: boolean;
  wikiLinks: boolean;
  highlight: boolean;
  superscript: boolean;
  subscript: boolean;
  frontMatter: boolean;
}
export interface Heading {
  level: number;
  text: string;
  slug: string;
  /** 1-based source line. */
  line: number;
}
export interface FrontMatter {
  kind: 'yaml' | 'toml';
  entries: Array<[string, string]>;
  raw: string;
}
export interface RenderOut {
  html: string;
  headings: Heading[];
  hasMath: boolean;
  hasMermaid: boolean;
  frontMatter: FrontMatter | null;
}

/** Markdown to sanitised HTML in Rust. Omitted options keep their defaults (sourcepos and front matter on, the rest off). */
export const renderMarkdown = (text: string, opts: Partial<RenderOpts> = {}) => invoke<RenderOut>('render_markdown', { text, opts });
// ---- Export (R132/R133): the backend opens the save dialog and writes the file; only the document's own path is sent.

export interface ExportInput {
  /** The enhanced HTML of the document (the backend sanitises it again). */
  html: string;
  title: string;
  docPath: string | null;
  /** The theme the app shows (checked like a theme file). */
  theme: unknown;
  /** The diagrams' own style sheets (each is checked). */
  diagramCss: string[];
}
export interface ExportOptions {
  theme: 'current' | 'clean';
  keepRemote: boolean;
  pageSize: 'A4' | 'Letter';
  margins: 'narrow' | 'normal' | 'wide';
  headerFooter: boolean;
}
/** Saved (with the path written) or cancelled in the dialog. Rejects with a short code: `bad-extension`, `same-file`, `io`, `too-large`, `pdf-timeout`, `pdf-failed`, `not-granted`. */
export type ExportResult = { status: 'saved'; path: string } | { status: 'cancelled' };
export const exportHtml = (input: ExportInput, opts: ExportOptions) => invoke<ExportResult>('export_html', { input, opts });
export const exportPdf = (input: ExportInput, opts: ExportOptions) => invoke<ExportResult>('export_pdf', { input, opts });
export const exportDocx = (text: string, title: string, docPath: string | null) => invoke<ExportResult>('export_docx', { text, title, docPath });
/** Show the last exported file in Explorer (the backend remembers which). */
export const exportReveal = () => invoke<void>('export_reveal');

/** Open an http, https or mailto link in the default program. Rejects any other scheme. */
export const openExternal = (url: string) => invoke<void>('open_external', { url });

// ---- File backstage --------------------------------------------------------------------------------------

export interface FileInfo {
  size: number;
  /** Milliseconds since the Unix epoch; null where the file system keeps no creation time. */
  created: number | null;
  modified: number | null;
}
export interface Template {
  name: string;
  path: string;
}
export interface AboutInfo {
  webview: string;
  os: string;
}
export const docInfo = (path: string) => invoke<FileInfo>('doc_info', { path });
export const templatesList = () => invoke<Template[]>('templates_list');
export const templatesOpenFolder = () => invoke<void>('templates_open_folder');
export const aboutInfo = () => invoke<AboutInfo>('about_info');

// ---- Updates (R136): signed, opt-in; a build without the user's key and endpoint reports `configured: false`.
export interface UpdateFound {
  version: string;
  notes: string | null;
}
export type UpdateErrorKind = 'NotConfigured' | 'NotOptedIn' | 'Network' | 'Signature' | 'NothingToInstall' | 'Failed';
export const updateStatus = () => invoke<{ configured: boolean }>('update_status');
/** `manual`: the user chose Check for updates; otherwise Rust refuses unless automatic checks are on. */
export const updateCheck = (manual: boolean) => invoke<UpdateFound | null>('update_check', { manual });
/** Download, verify and run the update the last check found; the app restarts. */
export const updateInstall = () => invoke<void>('update_install');
/** Where `settings.json` is kept. */
export const settingsPath = () => invoke<string>('settings_path');
/** The sections of `settings.json` that are not valid (they run on their defaults); `["json"]` for a file that is not JSON. */
export const settingsIssues = () => invoke<string[]>('settings_issues');

/** Rules ignored in one document, kept in the app data folder (never in the file). */
export interface DocIgnores {
  rules: string[];
  /** "Never send to AI" for this document. */
  neverSend?: boolean;
}
export const suggestIgnoresGet = (path: string) => invoke<DocIgnores>('suggest_ignores_get', { path });
export const suggestIgnoresSet = (path: string, ignores: DocIgnores) => invoke<DocIgnores>('suggest_ignores_set', { path, ignores });

/** A theme the user made or imported, as the backend keeps it: `id` is `user:<slug>`. The theme is checked again on this side. */
export interface UserThemeEntry {
  id: string;
  def: unknown;
}
export const themesList = () => invoke<UserThemeEntry[]>('themes_list');
/** Save the user theme named `def.name`; resolves to its id. Rejects with `exists` when another theme has that id, unless `replace`. */
export const themesSave = (def: unknown, replace = false) => invoke<string>('themes_save', { def, replace });
export const themesDelete = (id: string) => invoke<void>('themes_delete', { id });
/** A theme file the user picked in the native dialog: its name and its text (at most 1 MB). */
export interface PickedTheme {
  name: string;
  text: string;
}
/** The backend opens the dialog and reads the file; the page never names a path. Null when cancelled. */
export const themesImportPick = () => invoke<PickedTheme | null>('themes_import_pick');
/** The backend checks `def`, asks where to save it in the native dialog and writes it. Resolves to the file name, or null when cancelled. */
export const themesExport = (def: unknown) => invoke<string | null>('themes_export', { def });

// Typed wrappers for every backend command and window call the front end makes.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';

export type DocErrorKind = 'NotFound' | 'PermissionDenied' | 'ReadOnly' | 'Locked' | 'DiskFull' | 'InvalidEncoding' | 'Io';
export interface DocErrorInfo {
  kind: DocErrorKind;
  message: string;
}

/** Normalise whatever a failed invoke rejected with into `{ kind, message }`. */
export function asDocError(e: unknown): DocErrorInfo {
  if (e && typeof e === 'object' && 'kind' in e) {
    const o = e as { kind: unknown; message?: unknown };
    return { kind: String(o.kind) as DocErrorKind, message: String(o.message ?? '') };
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
export const docSave = (path: string, text: string, encoding: string, bom: boolean, eol: Eol) =>
  invoke<SaveInfo>('doc_save', { path, text, encoding, bom, eol });

export const recentList = () => invoke<Recent>('recent_list');
export const recentAdd = (path: string, kind: 'file' | 'folder') => invoke<void>('recent_add', { path, kind });
export const recentPin = (path: string, pinned: boolean) => invoke<void>('recent_pin', { path, pinned });
export const recentRemove = (path: string) => invoke<void>('recent_remove', { path });

export const dialogOpen = (kind: 'file' | 'folder', multiple: boolean) => invoke<string[]>('dialog_open', { kind, multiple });
export const dialogSave = (defaultName: string, defaultDir: string | null) =>
  invoke<string | null>('dialog_save', { defaultName, defaultDir });

export const startupPaths = () => invoke<string[]>('startup_paths');

export const OPEN_PATHS_EVENT = 'app://open-paths';
export const onOpenPaths = (fn: (paths: string[]) => void) => listen<string[]>(OPEN_PATHS_EVENT, (e) => fn(e.payload));

/** Files dropped onto the window. */
export const onFilesDropped = (fn: (paths: string[]) => void) =>
  getCurrentWebview().onDragDropEvent((e) => {
    if (e.payload.type === 'drop') fn(e.payload.paths);
  });

/** Run `fn` on a window close request; the close is held until `fn` resolves to true. */
export const onCloseRequested = (fn: () => Promise<boolean>) =>
  getCurrentWindow().onCloseRequested(async (e) => {
    e.preventDefault();
    if (await fn()) await getCurrentWindow().destroy();
  });

export const closeWindow = () => getCurrentWindow().destroy();

export async function setWindowTitle(title: string): Promise<void> {
  try {
    await getCurrentWindow().setTitle(title);
  } catch {
    // Outside the Tauri shell (unit tests, plain browser) there is no native window.
  }
}

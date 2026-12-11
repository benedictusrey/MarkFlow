// Typed wrappers for the opened-folder commands (Explorer, quick open, folder search).
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Heading } from './api';

export interface TreeEntry {
  name: string;
  path: string;
  dir: boolean;
}
export interface Tree {
  root: string;
  name: string;
  entries: TreeEntry[];
}
export interface FileIndex {
  files: string[];
  truncated: boolean;
}
export interface SearchOpts {
  regex: boolean;
  matchCase: boolean;
}
export interface SearchMatch {
  path: string;
  line: number;
  text: string;
  start: number;
  end: number;
}
export interface SearchOut {
  matches: SearchMatch[];
  truncated: boolean;
  cancelled: boolean;
}

export type WsErrorKind = 'NoFolder' | 'Outside' | 'InvalidName' | 'Exists' | 'NotFound' | 'BadPattern' | 'Io';
export interface WsErrorInfo {
  kind: WsErrorKind;
  message: string;
}

/** Normalise whatever a failed workspace call rejected with. */
export function asWsError(e: unknown): WsErrorInfo {
  if (e && typeof e === 'object' && 'kind' in e) {
    const o = e as { kind: unknown; message?: unknown };
    return { kind: String(o.kind) as WsErrorKind, message: String(o.message ?? '') };
  }
  return { kind: 'Io', message: typeof e === 'string' ? e : e instanceof Error ? e.message : String(e) };
}

export const workspaceOpen = (dir: string) => invoke<Tree>('workspace_open', { dir });
export const workspaceClose = () => invoke<void>('workspace_close');
export const workspaceList = (dir: string) => invoke<TreeEntry[]>('workspace_list', { dir });
export const workspaceIndex = () => invoke<FileIndex>('workspace_index');
export const workspaceHeadings = (path: string) => invoke<Heading[]>('workspace_headings', { path });
export const workspaceSearch = (query: string, opts: SearchOpts) => invoke<SearchOut>('workspace_search', { query, opts });
export const workspaceCreate = (parent: string, name: string, kind: 'file' | 'folder') => invoke<string>('workspace_create', { parent, name, kind });
export const workspaceRename = (path: string, newName: string) => invoke<string>('workspace_rename', { path, newName });
export const workspaceDelete = (path: string) => invoke<void>('workspace_delete', { path });

export const WORKSPACE_CHANGED = 'workspace://changed';
/** The folders (and entries) that changed under the root, 200 ms after the last change. */
export const onWorkspaceChanged = (fn: (paths: string[]) => void) => listen<string[]>(WORKSPACE_CHANGED, (e) => fn(e.payload));

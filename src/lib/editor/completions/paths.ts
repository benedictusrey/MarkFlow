// Folder listings for the path completions: asked of the disk once per folder and kept for a short while, so
// typing a path does not read the folder again for every letter. The cache is dropped when the watcher reports
// a change, and entries older than two seconds are asked for again.
import { pickedCompletion, startCompletion, type Completion } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import { completeFrontMatterKeys, completePaths, onWorkspaceChanged, type PathEntry } from '../../ipc/workspace';

export const CACHE_MS = 2000;
/** Documents a link can lead to (the same list the Explorer shows). */
export const DOCUMENT = /\.(md|markdown|mdown|mkd|txt)$/i;
/** Images the editor shows. */
export const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;

interface Held<T> {
  at: number;
  value: Promise<T>;
}
const folders = new Map<string, Held<PathEntry[]>>();
const keys = new Map<string, Held<string[]>>();
let watching = false;

export function clearPathCache(): void {
  folders.clear();
  keys.clear();
}

function watch(): void {
  if (watching) return;
  watching = true;
  try {
    onWorkspaceChanged(clearPathCache).catch(() => {
      watching = false;
    });
  } catch {
    watching = false;
  }
}

/** `a/./b/../c` as `a/c`, with `..` kept when there is nothing to go up from. */
export function normalizeDir(dir: string): string {
  const out: string[] = [];
  for (const part of dir.split(/[\\/]/)) {
    if (part === '' || part === '.') continue;
    if (part === '..' && out.length > 0 && out.at(-1) !== '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

export const folderOf = (file: string): string => {
  const i = Math.max(file.lastIndexOf('\\'), file.lastIndexOf('/'));
  return i >= 0 ? file.slice(0, i) : '';
};

/** `rel` (as written in a link) resolved against the folder of `docPath`, with forward slashes. */
export function resolveRelative(docPath: string, rel: string): string {
  const base = folderOf(docPath).replace(/\\/g, '/');
  const parts = base.split('/');
  for (const part of rel.split(/[\\/]/)) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (parts.length > 1) parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}

/** The entries of the folder `dir` (as typed, relative to the document), from the cache when it is fresh. Never rejects. */
export function listFolder(docPath: string, dir: string): Promise<PathEntry[]> {
  watch();
  const folder = dir.slice(0, Math.max(dir.lastIndexOf('/'), dir.lastIndexOf('\\')) + 1);
  const key = `${folderOf(docPath).replace(/\\/g, '/').toLowerCase()}|${normalizeDir(folder)}`;
  const held = folders.get(key);
  const now = Date.now();
  if (held && now - held.at < CACHE_MS) return held.value;
  const value = completePaths(docPath, folder).catch((): PathEntry[] => []);
  folders.set(key, { at: now, value });
  return value;
}

/** The front matter keys used beside the document, cached like a folder. Never rejects. */
export function listKeys(docPath: string): Promise<string[]> {
  watch();
  const held = keys.get(docPath);
  const now = Date.now();
  if (held && now - held.at < CACHE_MS) return held.value;
  const value = completeFrontMatterKeys(docPath).catch((): string[] => []);
  keys.set(docPath, { at: now, value });
  return value;
}

/** A path with a space or a parenthesis in it must be written between `<` and `>` in a link. */
export const needsWrap = (path: string): boolean => /[\s()<>]/.test(path);

/**
 * A name as it is written in a link: `%`, `#`, `<` and `>` as escapes (a `#` would start the fragment, a `%` an
 * escape), slashes kept. The trigger's `decodeURIComponent` and the preview's link and image paths read it back.
 */
export const encodeName = (name: string): string => name.replace(/[%#<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);

/**
 * What picking `name` does at `from..to` of a link destination that starts at `destStart`: the name goes in (a
 * folder with its slash, and the list goes on), and the destination is wrapped in `<...>` when it needs it. A
 * destination that was started with `<` gets its closing `>` after a file.
 */
export function pathApply(name: string, isDir: boolean, destStart: number) {
  return (view: EditorView, completion: Completion, from: number, to: number): void => {
    const doc = view.state.doc;
    const wrapped = doc.sliceString(destStart, destStart + 1) === '<';
    const typedDir = doc.sliceString(destStart + (wrapped ? 1 : 0), from);
    const written = encodeName(name);
    let insert = written + (isDir ? '/' : '');
    const changes: Array<{ from: number; to?: number; insert: string }> = [];
    let shift = 0;
    if (wrapped) {
      if (!isDir && doc.sliceString(to, to + 1) !== '>') insert += '>';
    } else if (needsWrap(typedDir + insert)) {
      changes.push({ from: destStart, insert: '<' });
      shift = 1;
      if (!isDir) insert += '>';
    }
    changes.push({ from, to, insert });
    view.dispatch({
      changes,
      selection: { anchor: from + shift + insert.length },
      userEvent: 'input.complete',
      annotations: pickedCompletion.of(completion),
    });
    // Going into a folder: the next level is listed without another key press.
    if (isDir) queueMicrotask(() => startCompletion(view));
  };
}

// The opened folder as the Explorer and quick open see it: a lazy tree (children are fetched when a folder is
// expanded), the file index for quick open, and the operations that change files (which keep open tabs in step).
import { t } from '../i18n/t';
import { dialogOpen, recentAdd } from '../ipc/api';
import {
  asWsError,
  onWorkspaceChanged,
  workspaceClose,
  workspaceCreate,
  workspaceDelete,
  workspaceDuplicate,
  workspaceIndex,
  workspaceList,
  workspaceMove,
  workspaceOpen,
  workspaceRename,
  type FileIndex,
  type TreeEntry,
} from '../ipc/workspace';
import { documents } from './documents.svelte';
import { settings, update } from './settings.svelte';
import { showPanel } from './sidebar.svelte';

/** Quick open never indexes more files than this (the backend caps at the same number). */
export const INDEX_CAP = 20_000;

/** The extensions the Explorer lists as documents; a new file with any other ending gets `.md` added. */
const DOC_EXT = /\.(md|markdown|mdown|mkd|txt)$/i;

export const workspace = $state({
  root: null as string | null,
  name: '',
  /** Children of every folder that was listed, by folder path. */
  nodes: {} as Record<string, TreeEntry[]>,
  expanded: {} as Record<string, true>,
  selected: null as string | null,
  /** The last thing that went wrong, as a sentence. */
  error: null as string | null,
  index: null as FileIndex | null,
  indexing: false,
});

const key = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const parentOf = (p: string) => {
  const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'));
  return i > 0 ? p.slice(0, i) : p;
};
const under = (p: string, folder: string) => key(p) === key(folder) || key(p).startsWith(key(folder) + '/');

/** A sentence for a failed workspace call. */
export function describeError(e: unknown, name = ''): string {
  const err = asWsError(e);
  const known = `explorer.error.${err.kind}`;
  const msg = t(known, { name });
  return msg === known ? t('explorer.error.Io', { name, reason: err.message }) : msg;
}

let stopListening: (() => void) | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let stale = new Set<string>();

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** Folders first, then names in natural order: `note 2` before `note 10`, upper and lower case alike. */
export const sortEntries = (entries: TreeEntry[], by: 'name' | 'newest' = 'name'): TreeEntry[] =>
  [...entries].sort((a, b) => Number(b.dir) - Number(a.dir) || (by === 'newest' ? (b.modified ?? 0) - (a.modified ?? 0) : 0) || collator.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

/** What else has to start from nothing when another folder is opened or this one is closed (the search, for one). */
export const folderChanged: Array<() => void> = [];
/** Called with the paths a watcher event names (null: the folder itself changed) when the files under the folder may have changed: checks that look at the disk look again. */
export const watcherEvents = new Set<(paths: string[] | null) => void>();

async function listInto(dir: string): Promise<void> {
  try {
    workspace.nodes[dir] = sortEntries(await workspaceList(dir));
  } catch {
    // The folder is gone (or moved): drop it and its children from the tree.
    for (const k of Object.keys(workspace.nodes)) if (under(k, dir)) delete workspace.nodes[k];
    for (const k of Object.keys(workspace.expanded)) if (under(k, dir)) delete workspace.expanded[k];
  }
}

/** Fetch the folders again that are showing and were named (all of them when none is named). */
export async function refresh(paths?: string[]): Promise<void> {
  if (!workspace.root) return;
  workspace.index = null;
  const shown = Object.keys(workspace.nodes);
  const wanted = paths ? shown.filter((d) => paths.some((p) => key(p) === key(d) || key(parentOf(p)) === key(d))) : shown;
  // Parents first, so a vanished folder takes its children with it.
  await Promise.all(wanted.sort((a, b) => a.length - b.length).map(listInto));
}

function watchRoot(): void {
  if (stopListening) return;
  let off = false;
  void onWorkspaceChanged((paths) => {
    watcherEvents.forEach((f) => f(paths));
    paths.forEach((p) => stale.add(p));
    clearTimeout(refreshTimer);
    // The backend already waited 200 ms; this only joins bursts that arrive close together.
    refreshTimer = setTimeout(() => {
      const list = [...stale];
      stale = new Set();
      void refresh(list);
    }, 50);
  })
    .then((un) => (off ? un() : (stopListening = () => un())))
    .catch(() => {});
  stopListening = () => {
    off = true;
  };
}

/** Ask for a folder and open it. */
export async function pickFolder(): Promise<boolean> {
  const [dir] = await dialogOpen('folder', false);
  return dir ? openFolderAt(dir) : false;
}

/** Open `dir` as the folder: the tree, the sidebar on Explorer, a recent-folder entry. Reports a failure and returns false. `again`: the folder of the last session, which moves nothing and fails without a word. */
export async function openFolderAt(dir: string, again = false): Promise<boolean> {
  try {
    const tree = await workspaceOpen(dir);
    workspace.root = tree.root;
    workspace.name = tree.name;
    workspace.nodes = { [tree.root]: sortEntries(tree.entries) };
    for (const f of folderChanged) f();
    watcherEvents.forEach((f) => f(null));
    workspace.expanded = {};
    workspace.selected = null;
    workspace.error = null;
    workspace.index = null;
    documents.folder = tree.root;
    watchRoot();
    if (again) return true;
    void recentAdd(tree.root, 'folder').catch(() => {});
    showPanel('explorer', false);
    return true;
  } catch (e) {
    if (!again) documents.bar = { tone: 'error', message: describeError(e, dir.split(/[\\/]/).pop() || dir) };
    return false;
  }
}

export async function closeFolder(): Promise<void> {
  workspace.root = null;
  workspace.name = '';
  workspace.nodes = {};
  workspace.expanded = {};
  workspace.selected = null;
  workspace.index = null;
  documents.folder = null;
  for (const f of folderChanged) f();
  watcherEvents.forEach((f) => f(null));
  await workspaceClose().catch(() => {});
}

export async function toggleFolder(dir: string): Promise<void> {
  if (workspace.expanded[dir]) {
    delete workspace.expanded[dir];
    return;
  }
  if (!workspace.nodes[dir]) await listInto(dir);
  workspace.expanded[dir] = true;
}

export async function expandTo(dir: string): Promise<void> {
  if (!workspace.root) return;
  const chain: string[] = [];
  for (let d = dir; under(d, workspace.root); d = parentOf(d)) {
    chain.unshift(d);
    if (key(d) === key(workspace.root)) break;
  }
  for (const d of chain) if (!workspace.expanded[d] && key(d) !== key(workspace.root)) await toggleFolder(d);
}

/** Make a new file or folder in `parent`. A name with no extension gets `.md` when it is a file. True when it was made. */
export async function createEntry(parent: string, name: string, kind: 'file' | 'folder'): Promise<boolean> {
  // A name that starts with a dot would be hidden from the tree the moment it was made.
  if (name.trim().startsWith('.')) {
    workspace.error = t('explorer.error.hidden', { name });
    return false;
  }
  const final = kind === 'file' && !DOC_EXT.test(name) ? `${name}.md` : name;
  try {
    const path = await workspaceCreate(parent, final, kind);
    await listInto(parent);
    if (key(parent) !== key(workspace.root ?? '')) workspace.expanded[parent] = true;
    workspace.selected = path;
    workspace.index = null;
    workspace.error = null;
    if (kind === 'file') await documents.open(path);
    return true;
  } catch (e) {
    workspace.error = describeError(e, final);
    return false;
  }
}

/** Rename; open documents under the path follow (tab title, watcher, recovery and history keys). */
export async function renameEntry(path: string, newName: string): Promise<boolean> {
  return relocate(path, newName, () => workspaceRename(path, newName));
}

/** Move into another folder of the tree, with everything that belongs to it, as for a rename. */
export async function moveEntry(path: string, folder: string): Promise<boolean> {
  if (key(parentOf(path)) === key(folder)) return true;
  return relocate(path, documentName(path), () => workspaceMove(path, folder));
}

const documentName = (path: string) => path.split(/[\\/]/).pop() || path;

async function relocate(path: string, name: string, act: () => Promise<string>): Promise<boolean> {
  try {
    const to = await act();
    documents.renamePath(path, to);
    followSettings(path, to);
    // The folder's own listing is stale, and so is anything cached below the old name.
    for (const k of Object.keys(workspace.nodes)) if (under(k, path)) delete workspace.nodes[k];
    for (const k of Object.keys(workspace.expanded)) if (under(k, path)) delete workspace.expanded[k];
    await listInto(parentOf(path));
    if (key(parentOf(to)) !== key(parentOf(path))) {
      await listInto(parentOf(to));
      await expandTo(parentOf(to));
    }
    workspace.selected = to;
    workspace.index = null;
    workspace.error = null;
    return true;
  } catch (e) {
    workspace.error = describeError(e, name);
    return false;
  }
}

/** Favourites and word goals are kept by path: they follow a file that moved, and a deleted one loses its favourite. */
function followSettings(from: string, to: string | null): void {
  const moved = (p: string) => (under(p, from) ? (to === null ? null : to + p.slice(from.length)) : p);
  const favourites = settings.explorer.favourites.flatMap((p) => moved(p) ?? []);
  const goals: Record<string, number | null> = {};
  if (to !== null) {
    for (const [p, n] of Object.entries(settings.writing.goals)) {
      if (!under(p, from)) continue;
      goals[p] = null;
      goals[moved(p)!] = n;
    }
  }
  if (favourites.join('\n') === settings.explorer.favourites.join('\n') && Object.keys(goals).length === 0) return;
  void update({ explorer: { favourites }, writing: { goals } }).catch(() => {});
}

/** Copy a file beside itself and select the copy. */
export async function duplicateEntry(path: string): Promise<boolean> {
  try {
    const copy = await workspaceDuplicate(path);
    await listInto(parentOf(path));
    workspace.selected = copy;
    workspace.index = null;
    workspace.error = null;
    return true;
  } catch (e) {
    workspace.error = describeError(e, documentName(path));
    return false;
  }
}

export const isFavourite = (path: string): boolean => settings.explorer.favourites.some((p) => key(p) === key(path));
export function toggleFavourite(path: string): void {
  const rest = settings.explorer.favourites.filter((p) => key(p) !== key(path));
  void update({ explorer: { favourites: rest.length < settings.explorer.favourites.length ? rest : [...rest, path] } }).catch(() => {});
}

/** Move to the Recycle Bin (the caller has asked). Open documents stay as unsaved tabs. */
export async function deleteEntry(path: string): Promise<boolean> {
  try {
    await workspaceDelete(path);
    documents.pathRemoved(path);
    followSettings(path, null);
    for (const k of Object.keys(workspace.nodes)) if (under(k, path)) delete workspace.nodes[k];
    for (const k of Object.keys(workspace.expanded)) if (under(k, path)) delete workspace.expanded[k];
    await listInto(parentOf(path));
    if (workspace.selected && under(workspace.selected, path)) workspace.selected = null;
    workspace.index = null;
    workspace.error = null;
    return true;
  } catch (e) {
    workspace.error = describeError(e, path.split(/[\\/]/).pop() ?? path);
    return false;
  }
}

/** The quick-open index of the folder, fetched once and kept until something changes. */
export async function ensureIndex(): Promise<FileIndex | null> {
  if (!workspace.root) return null;
  if (workspace.index) return workspace.index;
  if (workspace.indexing) return null;
  workspace.indexing = true;
  try {
    workspace.index = await workspaceIndex();
  } catch {
    workspace.index = null;
  } finally {
    workspace.indexing = false;
  }
  return workspace.index;
}

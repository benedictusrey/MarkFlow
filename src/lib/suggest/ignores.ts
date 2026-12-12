// Rules the user ignores in one document (A7 rule 6). Kept in memory per open document and, for a saved file,
// in the app-data sidecar next to the other caches, keyed by the file's path. Never written into the Markdown.
import { suggestIgnoresGet, suggestIgnoresSet } from '../ipc/api';

export interface IgnoreStore {
  /** Read the sidecar of `path` (null: an untitled document, memory only). Resolves true when the rules changed. */
  load(docId: string, path: string | null): Promise<boolean>;
  /** Wait for the sidecar of `path` to be read. False when it could not be read: the flag is then unknown. */
  ensure(docId: string, path: string | null): Promise<boolean>;
  /** Is the sidecar of `path` known (read, or there is none to read)? */
  isReady(docId: string, path: string | null): boolean;
  /** The sidecar was tried and could not be read: the flag is unknown, so nothing is sent until a read succeeds. */
  isUnreadable(docId: string): boolean;
  rules(docId: string): ReadonlySet<string>;
  isIgnored(docId: string, rule: string): boolean;
  /** "Never send to AI" for the document (A8): held in memory for an untitled one, in the sidecar for a saved one. */
  neverSend(docId: string): boolean;
  setNeverSend(docId: string, path: string | null, on: boolean): Promise<void>;
  ignoreRule(docId: string, path: string | null, rule: string): Promise<void>;
  unignoreRule(docId: string, path: string | null, rule: string): Promise<void>;
  /** The document now lives at `path` (Save As): that sidecar is read, merged with what is held, and only then written. */
  moveTo(docId: string, path: string | null): Promise<void>;
  forget(docId: string): void;
  subscribe(cb: () => void): () => void;
}

const NONE: ReadonlySet<string> = new Set();

/** Where the read of one document's sidecar stands, for the path it applies to. */
interface ReadState {
  path: string;
  status: 'pending' | 'ok' | 'failed';
  /** The read itself; resolves true when it changed the rules or the flag. */
  promise: Promise<boolean>;
  /** The last finished read of this path failed (kept while it is tried again): the flag is unknown. */
  unreadable: boolean;
  /** Tell the listeners when it is done, even with nothing new (the document moved: readiness changed). */
  announce: boolean;
}

export function createIgnoreStore(): IgnoreStore {
  const byDoc = new Map<string, Set<string>>();
  const never = new Set<string>();
  /** Documents whose flag was set by the user: the sidecar, read later, does not overwrite it. */
  const flagSet = new Set<string>();
  /**
   * The read state of each saved document, for the one path it applies to (the document's current path). A document
   * whose path changes (Save As, a rename) gets a new entry; an answer for an entry that is no longer current is dropped.
   */
  const reads = new Map<string, ReadState>();
  /** Documents with a change that has not been written because the current path's sidecar was not read yet. */
  const dirty = new Set<string>();
  const listeners = new Set<() => void>();
  const notify = () => [...listeners].forEach((cb) => cb());

  /** The path that counts for `docId`: the one a caller names, else the one the store already holds (fail closed). */
  const pathOf = (docId: string, path: string | null): string | null => path ?? reads.get(docId)?.path ?? null;
  const isOk = (docId: string, path: string | null): boolean => {
    const p = pathOf(docId, path);
    if (p === null) return true;
    const s = reads.get(docId);
    return s !== undefined && s.path === p && s.status === 'ok';
  };
  /** Is there anything of this document's that a sidecar it has not read yet must be told? */
  const hasState = (docId: string) => (byDoc.get(docId)?.size ?? 0) > 0 || never.has(docId) || flagSet.has(docId);

  /** Write the document's state to its current path, but only once that path has been read and merged. */
  async function persist(docId: string): Promise<void> {
    const s = reads.get(docId);
    if (!s) return; // Untitled: memory only.
    if (s.status !== 'ok') {
      // The sidecar may hold a flag or rules this page does not know: writing now would erase them.
      dirty.add(docId);
      return;
    }
    dirty.delete(docId);
    try {
      await suggestIgnoresSet(s.path, { rules: [...(byDoc.get(docId) ?? [])], neverSend: never.has(docId) });
    } catch {
      // The rule still holds for this session; it is only not remembered for the next one.
    }
  }

  async function read(docId: string, state: ReadState): Promise<boolean> {
    let rules: string[];
    let flag: boolean;
    try {
      const got = await suggestIgnoresGet(state.path);
      // A malformed answer is no answer: it is read again next time.
      rules = [...got.rules];
      flag = got.neverSend === true;
    } catch {
      if (reads.get(docId) !== state) return false; // The document has moved on (or closed): not its answer.
      state.status = 'failed';
      state.unreadable = true;
      notify();
      return false;
    }
    if (reads.get(docId) !== state) return false;
    const wasUnreadable = state.unreadable;
    const mine = byDoc.get(docId) ?? new Set<string>();
    const before = mine.size;
    rules.forEach((r) => mine.add(r));
    byDoc.set(docId, mine);
    // The restrictive side wins, unless the user chose the flag in this session.
    const flagChanged = flag && !flagSet.has(docId) && !never.has(docId);
    if (flagChanged) never.add(docId);
    state.status = 'ok';
    state.unreadable = false;
    const changed = mine.size !== before || flagChanged;
    if (changed || wasUnreadable || state.announce) notify();
    if (dirty.has(docId)) await persist(docId);
    return changed;
  }

  /** Start reading `path` for `docId`; it becomes the document's current path. */
  function start(docId: string, path: string, announce: boolean): ReadState {
    const prev = reads.get(docId);
    const state: ReadState = { path, status: 'pending', promise: Promise.resolve(false), unreadable: prev?.path === path && prev.unreadable, announce };
    reads.set(docId, state);
    state.promise = read(docId, state);
    return state;
  }

  /** The document now lives at `path`: what it holds is merged into that path's sidecar once it has been read. */
  function switchTo(docId: string, path: string): ReadState {
    if (hasState(docId)) dirty.add(docId);
    const state = start(docId, path, true);
    notify();
    return state;
  }

  /**
   * Read the sidecar of the document's current path. A read under way is shared; one that failed is tried again; one
   * that succeeded is not repeated. A path other than the one held means the document moved (a rename).
   */
  function load(docId: string, path: string | null): Promise<boolean> {
    const p = pathOf(docId, path);
    if (p === null) return Promise.resolve(false);
    const s = reads.get(docId);
    if (s && s.path !== p) return switchTo(docId, p).promise;
    if (s?.status === 'pending') return s.promise.then(() => false);
    if (s?.status === 'ok') return Promise.resolve(false);
    return start(docId, p, false).promise;
  }

  /** After a change in memory: written now if the current path is known, else kept dirty and the read is (re)tried. */
  async function changed(docId: string, path: string | null): Promise<void> {
    notify();
    const p = pathOf(docId, path);
    if (p === null) return;
    if (isOk(docId, p)) {
      await persist(docId);
      return;
    }
    dirty.add(docId);
    // A successful read writes what is dirty, once, after merging.
    await load(docId, p);
  }

  return {
    load,
    async ensure(docId, path) {
      if (pathOf(docId, path) === null) return true;
      await load(docId, path);
      return isOk(docId, path);
    },
    isReady: (docId, path) => isOk(docId, path),
    isUnreadable: (docId) => reads.get(docId)?.unreadable ?? false,
    rules: (docId) => byDoc.get(docId) ?? NONE,
    isIgnored: (docId, rule) => byDoc.get(docId)?.has(rule) ?? false,
    neverSend: (docId) => never.has(docId),
    async setNeverSend(docId, path, on) {
      flagSet.add(docId);
      if (on) never.add(docId);
      else never.delete(docId);
      await changed(docId, path);
    },
    async ignoreRule(docId, path, rule) {
      const mine = byDoc.get(docId) ?? new Set<string>();
      mine.add(rule);
      byDoc.set(docId, mine);
      await changed(docId, path);
    },
    async unignoreRule(docId, path, rule) {
      byDoc.get(docId)?.delete(rule);
      await changed(docId, path);
    },
    async moveTo(docId, path) {
      if (path === null) return;
      // The destination may already have a sidecar (an earlier file of that name): it is read and merged, never overwritten.
      await switchTo(docId, path).promise;
    },
    forget(docId) {
      byDoc.delete(docId);
      never.delete(docId);
      flagSet.delete(docId);
      reads.delete(docId);
      dirty.delete(docId);
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

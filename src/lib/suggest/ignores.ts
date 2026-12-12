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
  /** The flag is not known yet: the sidecar is unreadable, or the document moved and its new path is still being read. */
  isUnknown(docId: string): boolean;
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
  /**
   * Earlier paths of the document whose sidecar was never read (it was pending or failed when the document moved).
   * They are read and merged too before the state is 'ok', unless the user set the flag in this session.
   */
  sources: string[];
}

/** One sidecar as read: rules and flag, or the failure. */
type Got = { ok: true; rules: string[]; flag: boolean } | { ok: false };

async function fetchSidecar(path: string): Promise<Got> {
  try {
    const got = await suggestIgnoresGet(path);
    // A malformed answer is no answer: it is read again next time.
    return { ok: true, rules: [...got.rules], flag: got.neverSend === true };
  } catch {
    return { ok: false };
  }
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
  /** Documents with a change not written yet: the current path was not read, a write is queued, or a write failed. */
  const dirty = new Set<string>();
  /** The last write queued for each document: writes go out one at a time, in order. */
  const writing = new Map<string, Promise<void>>();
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

  /**
   * Write the document's state to its current path, but only once that path has been read and merged. Writes are queued
   * per document, and each takes the state as it is when its turn comes, so a later state is never overtaken by an
   * earlier one; a queued write that finds nothing left to write is skipped.
   */
  function persist(docId: string): Promise<void> {
    const s = reads.get(docId);
    if (!s) return Promise.resolve(); // Untitled: memory only.
    // Until the turn comes (or for good, when the sidecar may hold what this page does not know) it is dirty.
    dirty.add(docId);
    if (s.status !== 'ok') return Promise.resolve();
    const job = (writing.get(docId) ?? Promise.resolve()).then(async () => {
      const cur = reads.get(docId);
      // Moved on, or already written by an earlier turn: the new path's read writes it, or there is nothing to do.
      if (cur !== s || cur.status !== 'ok' || !dirty.has(docId)) return;
      dirty.delete(docId);
      try {
        await suggestIgnoresSet(cur.path, { rules: [...(byDoc.get(docId) ?? [])], neverSend: never.has(docId) });
      } catch {
        // The rule still holds for this session; it is written by the next caller that finds it dirty.
        dirty.add(docId);
      }
    });
    writing.set(docId, job);
    void job.finally(() => {
      if (writing.get(docId) === job) writing.delete(docId);
    });
    return job;
  }

  /** Merge what a sidecar holds: rules united, the flag OR'd unless the user chose it in this session. */
  function merge(docId: string, rules: string[], flag: boolean): boolean {
    const mine = byDoc.get(docId) ?? new Set<string>();
    const before = mine.size;
    rules.forEach((r) => mine.add(r));
    byDoc.set(docId, mine);
    const flagChanged = flag && !flagSet.has(docId) && !never.has(docId);
    if (flagChanged) never.add(docId);
    return mine.size !== before || flagChanged;
  }

  async function read(docId: string, state: ReadState): Promise<boolean> {
    const paths = [state.path, ...state.sources];
    const got = await Promise.all(paths.map(fetchSidecar));
    if (reads.get(docId) !== state) return false; // The document has moved on (or closed): not its answer.
    const wasUnreadable = state.unreadable;
    let changed = false;
    // What could be read is merged even when something else failed: it only adds restrictions and is not written yet.
    got.forEach((g) => {
      if (g.ok) changed = merge(docId, g.rules, g.flag) || changed;
    });
    // An earlier path that was read is done with; one that was not stays, unless the user has chosen the flag.
    state.sources = state.sources.filter((_, i) => !got[i + 1]!.ok && !flagSet.has(docId));
    if (!got[0]!.ok || state.sources.length > 0) {
      state.status = 'failed';
      state.unreadable = true;
      notify();
      return false;
    }
    state.status = 'ok';
    state.unreadable = false;
    if (changed || wasUnreadable || state.announce) notify();
    if (dirty.has(docId)) await persist(docId);
    return changed;
  }

  /** Start reading `path` for `docId`; it becomes the document's current path. */
  function start(docId: string, path: string, announce: boolean): ReadState {
    const prev = reads.get(docId);
    // A previous path that was never read is not forgotten: its sidecar may say "never send".
    const sources = prev ? [...prev.sources, ...(prev.status !== 'ok' && prev.path !== path ? [prev.path] : [])].filter((x) => x !== path) : [];
    const state: ReadState = {
      path,
      status: 'pending',
      promise: Promise.resolve(false),
      unreadable: prev?.path === path && prev.unreadable,
      announce: announce || (prev?.announce === true && prev.path === path),
      sources,
    };
    reads.set(docId, state);
    state.promise = read(docId, state);
    return state;
  }

  /** The document now lives at `path`: what it holds is merged into that path's sidecar once it has been read. */
  function switchTo(docId: string, path: string): ReadState {
    const state = start(docId, path, true);
    if (hasState(docId) || state.sources.length > 0) dirty.add(docId);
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
    if (s?.status === 'ok') {
      // A write that failed earlier is tried again by the next caller.
      if (dirty.has(docId)) return persist(docId).then(() => false);
      return Promise.resolve(false);
    }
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
    isUnknown: (docId) => {
      const s = reads.get(docId);
      return s !== undefined && s.status !== 'ok' && (s.unreadable || s.announce);
    },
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
      writing.delete(docId);
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

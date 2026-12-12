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
  /** The document now lives at `path` (Save As): its rules are written there too. */
  moveTo(docId: string, path: string | null): Promise<void>;
  forget(docId: string): void;
  subscribe(cb: () => void): () => void;
}

const NONE: ReadonlySet<string> = new Set();

export function createIgnoreStore(): IgnoreStore {
  const byDoc = new Map<string, Set<string>>();
  const never = new Set<string>();
  /** Documents whose flag was set by the user: the sidecar, read later, does not overwrite it. */
  const flagSet = new Set<string>();
  const loading = new Map<string, Promise<boolean>>();
  const loaded = new Set<string>();
  /** Documents whose sidecar was tried and could not be read. */
  const unreadable = new Set<string>();
  const listeners = new Set<() => void>();
  const notify = () => [...listeners].forEach((cb) => cb());

  /** Documents with a change that could not be written because their sidecar had not been read. */
  const dirty = new Set<string>();

  async function persist(docId: string, path: string | null): Promise<void> {
    if (path === null) return;
    // A sidecar that was never read successfully may hold a flag or rules this page does not know: writing would erase them.
    // The change stays in memory and is written when a later read succeeds.
    if (!loaded.has(docId)) {
      dirty.add(docId);
      return;
    }
    dirty.delete(docId);
    try {
      await suggestIgnoresSet(path, { rules: [...(byDoc.get(docId) ?? [])], neverSend: never.has(docId) });
    } catch {
      // The rule still holds for this session; it is only not remembered for the next one.
    }
  }

  async function read(docId: string, path: string): Promise<boolean> {
    let stored: string[] = [];
    let flag = false;
    try {
      const got = await suggestIgnoresGet(path);
      stored = got.rules;
      flag = got.neverSend === true;
    } catch {
      // Not cached: the next look tries again.
      loading.delete(docId);
      unreadable.add(docId);
      notify();
      return false;
    }
    loaded.add(docId);
    unreadable.delete(docId);
    const mine = byDoc.get(docId) ?? new Set<string>();
    const before = mine.size;
    stored.forEach((r) => mine.add(r));
    byDoc.set(docId, mine);
    const flagChanged = flag && !flagSet.has(docId) && !never.has(docId);
    if (flagChanged) never.add(docId);
    if (dirty.has(docId)) await persist(docId, path);
    if (mine.size === before && !flagChanged) return false;
    notify();
    return true;
  }

  /** Once per document; a change made before the sidecar was read must not overwrite what is in it. */
  function load(docId: string, path: string | null): Promise<boolean> {
    if (path === null) return Promise.resolve(false);
    const known = loading.get(docId);
    if (known) return known.then(() => false);
    const p = read(docId, path);
    // Set after the call starts: a failure inside `read` deletes the entry, and must find it there.
    loading.set(docId, p);
    return p;
  }

  return {
    load,
    async ensure(docId, path) {
      if (path === null) return true;
      await load(docId, path);
      return loaded.has(docId);
    },
    isReady: (docId, path) => path === null || loaded.has(docId),
    isUnreadable: (docId) => unreadable.has(docId),
    rules: (docId) => byDoc.get(docId) ?? NONE,
    isIgnored: (docId, rule) => byDoc.get(docId)?.has(rule) ?? false,
    neverSend: (docId) => never.has(docId),
    async setNeverSend(docId, path, on) {
      await load(docId, path);
      flagSet.add(docId);
      if (on) never.add(docId);
      else never.delete(docId);
      notify();
      await persist(docId, path);
    },
    async ignoreRule(docId, path, rule) {
      await load(docId, path);
      const mine = byDoc.get(docId) ?? new Set<string>();
      mine.add(rule);
      byDoc.set(docId, mine);
      notify();
      await persist(docId, path);
    },
    async unignoreRule(docId, path, rule) {
      await load(docId, path);
      byDoc.get(docId)?.delete(rule);
      notify();
      await persist(docId, path);
    },
    async moveTo(docId, path) {
      if (path === null) return;
      // The destination may already have a sidecar (an earlier file of that name): it is read and merged, never overwritten.
      let stored: { rules: string[]; neverSend?: boolean };
      try {
        stored = await suggestIgnoresGet(path);
      } catch {
        // Unknown: nothing is written and nothing is sent until it can be read.
        unreadable.add(docId);
        loaded.delete(docId);
        notify();
        return;
      }
      const mine = byDoc.get(docId) ?? new Set<string>();
      stored.rules.forEach((r) => mine.add(r));
      byDoc.set(docId, mine);
      // The restrictive side wins, unless the user chose the flag in this session.
      if (stored.neverSend === true && !flagSet.has(docId)) never.add(docId);
      unreadable.delete(docId);
      loaded.add(docId);
      notify();
      if (mine.size === 0 && !never.has(docId)) return;
      await persist(docId, path);
    },
    forget(docId) {
      byDoc.delete(docId);
      never.delete(docId);
      flagSet.delete(docId);
      loading.delete(docId);
      loaded.delete(docId);
      dirty.delete(docId);
      unreadable.delete(docId);
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

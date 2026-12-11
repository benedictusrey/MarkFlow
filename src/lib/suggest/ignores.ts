// Rules the user ignores in one document (A7 rule 6). Kept in memory per open document and, for a saved file,
// in the app-data sidecar next to the other caches, keyed by the file's path. Never written into the Markdown.
import { suggestIgnoresGet, suggestIgnoresSet } from '../ipc/api';

export interface IgnoreStore {
  /** Read the sidecar of `path` (null: an untitled document, memory only). Resolves true when the rules changed. */
  load(docId: string, path: string | null): Promise<boolean>;
  rules(docId: string): ReadonlySet<string>;
  isIgnored(docId: string, rule: string): boolean;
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
  const loading = new Map<string, Promise<boolean>>();
  const listeners = new Set<() => void>();
  const notify = () => [...listeners].forEach((cb) => cb());

  async function persist(docId: string, path: string | null): Promise<void> {
    if (path === null) return;
    try {
      await suggestIgnoresSet(path, { rules: [...(byDoc.get(docId) ?? [])] });
    } catch {
      // The rule still holds for this session; it is only not remembered for the next one.
    }
  }

  async function read(docId: string, path: string): Promise<boolean> {
    let stored: string[] = [];
    try {
      stored = (await suggestIgnoresGet(path)).rules;
    } catch {
      // Not cached: the next look tries again.
      loading.delete(docId);
      return false;
    }
    const mine = byDoc.get(docId) ?? new Set<string>();
    const before = mine.size;
    stored.forEach((r) => mine.add(r));
    byDoc.set(docId, mine);
    if (mine.size === before) return false;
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
    rules: (docId) => byDoc.get(docId) ?? NONE,
    isIgnored: (docId, rule) => byDoc.get(docId)?.has(rule) ?? false,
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
      if (path === null || (byDoc.get(docId)?.size ?? 0) === 0) return;
      await persist(docId, path);
    },
    forget(docId) {
      byDoc.delete(docId);
      loading.delete(docId);
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

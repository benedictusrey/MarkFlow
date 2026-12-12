import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createIgnoreStore } from './ignores';

/** A stand-in for the sidecar files: path to the rules stored for it. */
let disk: Map<string, string[]>;
/** The documents whose sidecar says "never send to AI". */
let never: Set<string>;
let calls: Array<[string, unknown]>;
beforeEach(() => {
  disk = new Map();
  never = new Set();
  calls = [];
  mockIPC((cmd, args) => {
    calls.push([cmd, args]);
    const a = args as { path: string; ignores?: { rules: string[]; neverSend?: boolean } };
    if (cmd === 'suggest_ignores_get') return { rules: disk.get(a.path) ?? [], neverSend: never.has(a.path) };
    if (cmd === 'suggest_ignores_set') {
      disk.set(a.path, a.ignores!.rules);
      if (a.ignores!.neverSend) never.add(a.path);
      else never.delete(a.path);
      return a.ignores;
    }
    return null;
  });
});
afterEach(() => clearMocks());

describe('ignores kept for a document', () => {
  it('remembers an ignored rule and keeps it after a reload (a new store reads the sidecar)', async () => {
    const first = createIgnoreStore();
    await first.load('d1', 'C:\\n\\a.md');
    expect(first.rules('d1').size).toBe(0);
    await first.ignoreRule('d1', 'C:\\n\\a.md', 'hygiene.trailing-spaces');
    expect(first.isIgnored('d1', 'hygiene.trailing-spaces')).toBe(true);
    expect(disk.get('C:\\n\\a.md')).toEqual(['hygiene.trailing-spaces']);

    const reloaded = createIgnoreStore();
    expect(reloaded.isIgnored('d9', 'hygiene.trailing-spaces')).toBe(false);
    await reloaded.load('d9', 'C:\\n\\a.md');
    expect(reloaded.isIgnored('d9', 'hygiene.trailing-spaces')).toBe(true);
    await reloaded.load('d8', 'C:\\n\\b.md');
    expect(reloaded.isIgnored('d8', 'hygiene.trailing-spaces')).toBe(false);
  });

  it('keeps the rules of an untitled document in memory only', async () => {
    const store = createIgnoreStore();
    await store.load('u1', null);
    await store.ignoreRule('u1', null, 'style.filler');
    expect(store.isIgnored('u1', 'style.filler')).toBe(true);
    expect(calls).toEqual([]);
  });

  it('turns a rule back on', async () => {
    const store = createIgnoreStore();
    await store.ignoreRule('d1', 'C:\\n\\a.md', 'a.b');
    await store.ignoreRule('d1', 'C:\\n\\a.md', 'c.d');
    await store.unignoreRule('d1', 'C:\\n\\a.md', 'a.b');
    expect([...store.rules('d1')]).toEqual(['c.d']);
    expect(disk.get('C:\\n\\a.md')).toEqual(['c.d']);
  });

  it('tells its listeners when the rules change, including when they arrive from disk', async () => {
    disk.set('C:\\n\\a.md', ['x.y']);
    const store = createIgnoreStore();
    let n = 0;
    store.subscribe(() => n++);
    await store.load('d1', 'C:\\n\\a.md');
    expect(n).toBe(1);
    await store.load('d1', 'C:\\n\\a.md');
    expect(n).toBe(1);
    await store.ignoreRule('d1', 'C:\\n\\a.md', 'z.z');
    expect(n).toBe(2);
  });

  it('still ignores in memory when the sidecar cannot be written', async () => {
    mockIPC(() => {
      throw 'disk full';
    });
    const store = createIgnoreStore();
    await store.ignoreRule('d1', 'C:\\n\\a.md', 'a.b');
    expect(store.isIgnored('d1', 'a.b')).toBe(true);
  });

  it('writes the rules under the new path when the document is saved as', async () => {
    const store = createIgnoreStore();
    await store.ignoreRule('d1', 'C:\\n\\a.md', 'a.b');
    await store.moveTo('d1', 'C:\\n\\copy.md');
    expect(disk.get('C:\\n\\copy.md')).toEqual(['a.b']);
    await store.moveTo('d2', 'C:\\n\\other.md');
    expect(disk.has('C:\\n\\other.md')).toBe(false);
  });

  it('forgets a closed document', async () => {
    const store = createIgnoreStore();
    await store.ignoreRule('d1', null, 'a.b');
    store.forget('d1');
    expect(store.isIgnored('d1', 'a.b')).toBe(false);
  });
});

describe('a sidecar that could not be read', () => {
  it('is read again the next time, the failure is not remembered', async () => {
    let failures = 1;
    mockIPC((cmd, args) => {
      if (cmd === 'suggest_ignores_get') {
        if (failures-- > 0) throw new Error('disk busy');
        void args;
        return { rules: ['hygiene.trailing-spaces'] };
      }
      return null;
    });
    const store = createIgnoreStore();
    expect(await store.load('d1', 'C:\\n\\a.md')).toBe(false);
    expect(store.isIgnored('d1', 'hygiene.trailing-spaces')).toBe(false);
    expect(await store.load('d1', 'C:\\n\\a.md')).toBe(true);
    expect(store.isIgnored('d1', 'hygiene.trailing-spaces')).toBe(true);
    // And once read, it is not read again.
    failures = 1;
    expect(await store.load('d1', 'C:\\n\\a.md')).toBe(false);
    expect(failures).toBe(1);
  });

  it('an ignore made after a failed read still reads the sidecar first, so nothing in it is overwritten', async () => {
    const writes: string[][] = [];
    let failures = 1;
    mockIPC((cmd, args) => {
      if (cmd === 'suggest_ignores_get') {
        if (failures-- > 0) throw new Error('disk busy');
        return { rules: ['style.filler'] };
      }
      if (cmd === 'suggest_ignores_set') {
        writes.push((args as { ignores: { rules: string[] } }).ignores.rules);
        return args;
      }
      return null;
    });
    const store = createIgnoreStore();
    await store.load('d1', 'C:\\n\\a.md');
    await store.ignoreRule('d1', 'C:\\n\\a.md', 'hygiene.trailing-spaces');
    expect(writes.at(-1)!.sort()).toEqual(['hygiene.trailing-spaces', 'style.filler']);
  });
});

describe('a sidecar that stays unreadable', () => {
  const PATH = 'C:\\n\\bad.md';
  const stuck = (writes: unknown[]) =>
    mockIPC((cmd, args) => {
      if (cmd === 'suggest_ignores_get') throw new Error('corrupt');
      if (cmd === 'suggest_ignores_set') writes.push(args);
      return null;
    });

  it('never writes over it: rules and the flag stay in memory only', async () => {
    const writes: unknown[] = [];
    stuck(writes);
    const store = createIgnoreStore();
    await store.ignoreRule('d1', PATH, 'style.filler');
    await store.unignoreRule('d1', PATH, 'style.filler');
    await store.setNeverSend('d1', PATH, true);
    await store.moveTo('d1', PATH);
    expect(writes).toEqual([]);
    expect(store.neverSend('d1')).toBe(true);
  });

  it('is not ready, so a send check can say it is unreadable', async () => {
    stuck([]);
    const store = createIgnoreStore();
    expect(store.isReady('d1', PATH)).toBe(false);
    expect(await store.ensure('d1', PATH)).toBe(false);
  });

  it('what was asked meanwhile is written once the file can be read', async () => {
    const writes: Array<{ ignores: { rules: string[]; neverSend: boolean } }> = [];
    let broken = true;
    mockIPC((cmd, args) => {
      if (cmd === 'suggest_ignores_get') {
        if (broken) throw new Error('corrupt');
        return { rules: ['style.filler'], neverSend: true };
      }
      if (cmd === 'suggest_ignores_set') writes.push(args as never);
      return null;
    });
    const store = createIgnoreStore();
    await store.ignoreRule('d1', PATH, 'hygiene.trailing-spaces');
    expect(writes).toEqual([]);
    broken = false;
    expect(await store.ensure('d1', PATH)).toBe(true);
    expect(writes.at(-1)!.ignores.rules.sort()).toEqual(['hygiene.trailing-spaces', 'style.filler']);
    expect(writes.at(-1)!.ignores.neverSend).toBe(true);
  });
});

describe('save as onto a path that has a sidecar', () => {
  const B = 'C:\\n\\b.md';
  it('keeps the flag that is stored there (the restrictive side wins) and unites the rules', async () => {
    disk.set(B, ['style.filler']);
    never.add(B);
    const store = createIgnoreStore();
    await store.ignoreRule('d1', null, 'hygiene.trailing-spaces');
    await store.moveTo('d1', B);
    expect(store.neverSend('d1')).toBe(true);
    expect([...store.rules('d1')].sort()).toEqual(['hygiene.trailing-spaces', 'style.filler']);
    expect(never.has(B)).toBe(true);
    expect([...(disk.get(B) ?? [])].sort()).toEqual(['hygiene.trailing-spaces', 'style.filler']);
  });

  it('a flag the user set in this session is the user\'s: turning it off is kept', async () => {
    never.add(B);
    const store = createIgnoreStore();
    await store.setNeverSend('d1', null, true);
    await store.setNeverSend('d1', null, false);
    await store.ignoreRule('d1', null, 'style.filler');
    await store.moveTo('d1', B);
    expect(store.neverSend('d1')).toBe(false);
    expect(never.has(B)).toBe(false);
  });

  it('an unreadable destination is not written, and the document is unreadable until it can be read', async () => {
    const writes: unknown[] = [];
    mockIPC((cmd, args) => {
      if (cmd === 'suggest_ignores_get') throw new Error('corrupt');
      if (cmd === 'suggest_ignores_set') writes.push(args);
      return null;
    });
    const store = createIgnoreStore();
    await store.ignoreRule('d1', null, 'style.filler');
    await store.moveTo('d1', B);
    expect(writes).toEqual([]);
    expect(store.isUnreadable('d1')).toBe(true);
    expect(store.isReady('d1', B)).toBe(false);
  });
});

describe('Never send to AI, kept for a document', () => {
  it('is off by default, stays on after a reload through the sidecar, and tells the listeners', async () => {
    const store = createIgnoreStore();
    let told = 0;
    store.subscribe(() => told++);
    await store.load('d1', 'C:\\n\\a.md');
    expect(store.neverSend('d1')).toBe(false);
    await store.setNeverSend('d1', 'C:\\n\\a.md', true);
    expect(store.neverSend('d1')).toBe(true);
    expect(told).toBe(1);
    expect(never.has('C:\\n\\a.md')).toBe(true);

    const reloaded = createIgnoreStore();
    await reloaded.load('d9', 'C:\\n\\a.md');
    expect(reloaded.neverSend('d9')).toBe(true);
    await reloaded.setNeverSend('d9', 'C:\\n\\a.md', false);
    expect(never.has('C:\\n\\a.md')).toBe(false);
  });

  it('keeps the rules when the flag changes, and the flag when a rule changes', async () => {
    const store = createIgnoreStore();
    await store.ignoreRule('d1', 'C:\\n\\a.md', 'style.filler');
    await store.setNeverSend('d1', 'C:\\n\\a.md', true);
    await store.ignoreRule('d1', 'C:\\n\\a.md', 'style.passive');
    expect(disk.get('C:\\n\\a.md')).toEqual(['style.filler', 'style.passive']);
    expect(never.has('C:\\n\\a.md')).toBe(true);
  });

  it('for an untitled document is held in memory only, and Save as carries it to the file', async () => {
    const store = createIgnoreStore();
    await store.setNeverSend('u1', null, true);
    expect(store.neverSend('u1')).toBe(true);
    expect(calls.filter(([c]) => c === 'suggest_ignores_set')).toHaveLength(0);
    await store.moveTo('u1', 'C:\\n\\saved.md');
    expect(never.has('C:\\n\\saved.md')).toBe(true);
    // A document with nothing set writes nothing.
    await store.moveTo('u2', 'C:\\n\\other.md');
    expect(disk.has('C:\\n\\other.md')).toBe(false);
  });

  it('a flag set before the sidecar was read is not lost to it', async () => {
    const store = createIgnoreStore();
    never.add('C:\\n\\a.md');
    await store.setNeverSend('d1', 'C:\\n\\a.md', false);
    expect(store.neverSend('d1')).toBe(false);
    expect(never.has('C:\\n\\a.md')).toBe(false);
  });
});

describe('each sidecar path has its own read state (save as never races)', () => {
  const A = 'C:\\n\\a.md';
  const B = 'C:\\n\\b.md';
  type Stored = { rules: string[]; neverSend?: boolean };
  type Pending = { path: string; resolve: (v: Stored) => void; reject: (e: unknown) => void };
  /** Reads of the sidecar wait here until the test answers them; writes are recorded. */
  let pending: Pending[];
  let writes: Array<{ path: string; ignores: { rules: string[]; neverSend: boolean } }>;
  let gets: string[];
  beforeEach(() => {
    pending = [];
    writes = [];
    gets = [];
    mockIPC((cmd, args) => {
      const a = args as { path: string; ignores?: { rules: string[]; neverSend: boolean } };
      if (cmd === 'suggest_ignores_get') {
        gets.push(a.path);
        return new Promise<Stored>((resolve, reject) => pending.push({ path: a.path, resolve, reject }));
      }
      if (cmd === 'suggest_ignores_set') writes.push({ path: a.path, ignores: a.ignores! });
      return null;
    });
  });
  const flush = () => new Promise<void>((r) => setTimeout(r, 0));
  /** Answer the oldest read still waiting. */
  const answer = async (v: Stored | Error) => {
    await flush();
    const p = pending.shift()!;
    if (v instanceof Error) p.reject(v);
    else p.resolve(v);
    await flush();
  };

  async function savedAt(store: ReturnType<typeof createIgnoreStore>, docId: string, path: string) {
    const l = store.load(docId, path);
    await answer({ rules: [] });
    await l;
  }

  it('save as from a saved document onto an unreadable destination: unreadable, nothing written; a later read merges and writes', async () => {
    const store = createIgnoreStore();
    await savedAt(store, 'd1', A);
    await store.ignoreRule('d1', A, 'style.filler');
    expect(writes).toHaveLength(1);
    writes = [];

    const move = store.moveTo('d1', B);
    await answer(new Error('corrupt'));
    await move;
    expect(writes).toEqual([]);
    expect(store.isUnreadable('d1')).toBe(true);
    expect(store.isReady('d1', B)).toBe(false);

    // The next caller reads again (the failure is not cached), and the merge is written once.
    const e = store.ensure('d1', B);
    await answer({ rules: ['style.passive'], neverSend: true });
    expect(await e).toBe(true);
    expect(gets.at(-1)).toBe(B);
    expect(writes).toHaveLength(1);
    expect(writes[0]!.path).toBe(B);
    expect(writes[0]!.ignores.rules.sort()).toEqual(['style.filler', 'style.passive']);
    expect(writes[0]!.ignores.neverSend).toBe(true);
    expect(store.neverSend('d1')).toBe(true);
    expect(store.isUnreadable('d1')).toBe(false);
  });

  it('while the destination read is pending: nothing is written, not ready; afterwards one merged write', async () => {
    const store = createIgnoreStore();
    await savedAt(store, 'd1', A);
    const move = store.moveTo('d1', B);
    expect(store.isReady('d1', B)).toBe(false);
    let ensured: boolean | undefined;
    void store.ensure('d1', B).then((v) => (ensured = v));
    const ig = store.ignoreRule('d1', B, 'style.filler');
    const ns = store.setNeverSend('d1', B, false);
    await flush();
    expect(writes).toEqual([]);
    expect(ensured).toBeUndefined();
    expect(store.isReady('d1', B)).toBe(false);
    expect(gets.filter((p) => p === B)).toHaveLength(1);

    await answer({ rules: ['style.passive'], neverSend: true });
    await Promise.all([move, ig, ns]);
    expect(ensured).toBe(true);
    expect(store.isReady('d1', B)).toBe(true);
    expect(writes).toHaveLength(1);
    expect(writes[0]!.path).toBe(B);
    expect(writes[0]!.ignores.rules.sort()).toEqual(['style.filler', 'style.passive']);
    // The user switched it off in this session: that choice is kept.
    expect(writes[0]!.ignores.neverSend).toBe(false);
  });

  it('a destination that says never send stays never send after save as', async () => {
    const store = createIgnoreStore();
    await savedAt(store, 'd1', A);
    await store.ignoreRule('d1', A, 'style.filler');
    writes = [];
    const move = store.moveTo('d1', B);
    await answer({ rules: [], neverSend: true });
    await move;
    expect(store.neverSend('d1')).toBe(true);
    expect(writes.every((w) => w.ignores.neverSend)).toBe(true);
    expect(writes.at(-1)!.path).toBe(B);
  });

  it('concurrent loads share one read; after a failure the next call reads again', async () => {
    const store = createIgnoreStore();
    const one = store.load('d1', A);
    const two = store.load('d1', A);
    const three = store.ensure('d1', A);
    await flush();
    expect(gets).toEqual([A]);
    await answer(new Error('busy'));
    await Promise.all([one, two]);
    expect(await three).toBe(false);
    const again = store.ensure('d1', A);
    await answer({ rules: [] });
    expect(await again).toBe(true);
    expect(gets).toEqual([A, A]);
  });

  it('a late answer for a path the document has left is ignored', async () => {
    const store = createIgnoreStore();
    const first = store.load('d1', A);
    const move = store.moveTo('d1', B);
    await flush();
    // A was still being read: it is read again for B's readiness (M1), and the first read of A is left behind.
    expect(pending.map((p) => p.path)).toEqual([A, B, A]);
    pending.pop()!.resolve({ rules: [] });
    pending.pop()!.resolve({ rules: [] });
    await move;
    await answer({ rules: ['style.filler'], neverSend: true });
    await first;
    expect(store.neverSend('d1')).toBe(false);
    expect(store.isIgnored('d1', 'style.filler')).toBe(false);
    expect(store.isReady('d1', B)).toBe(true);
    expect(writes.filter((w) => w.path === A)).toEqual([]);
  });

  it('a failure for a path the document has left does not make it unreadable', async () => {
    const store = createIgnoreStore();
    const first = store.load('d1', A);
    const move = store.moveTo('d1', B);
    await flush();
    pending.pop()!.resolve({ rules: [] });
    pending.pop()!.resolve({ rules: [] });
    await move;
    await answer(new Error('corrupt'));
    await first;
    expect(store.isUnreadable('d1')).toBe(false);
    expect(store.isReady('d1', B)).toBe(true);
  });

  it('a path change while the old path is unknown keeps the doc not ready until the old path is read', async () => {
    const store = createIgnoreStore();
    // P1's sidecar is corrupt.
    const l = store.load('d1', A);
    await answer(new Error('corrupt'));
    await l;
    expect(store.isUnreadable('d1')).toBe(true);
    // Save As to a fresh P2: P2 reads fine, P1 still fails.
    const move = store.moveTo('d1', B);
    await flush();
    expect(pending.map((p) => p.path).sort()).toEqual([A, B].sort());
    for (const p of [...pending]) {
      pending.splice(pending.indexOf(p), 1);
      if (p.path === A) p.reject(new Error('corrupt'));
      else p.resolve({ rules: [] });
    }
    await move;
    expect(store.isReady('d1', B)).toBe(false);
    expect(await Promise.race([store.ensure('d1', B), flush().then(() => 'pending')])).toBe('pending');
    // The ensure above started a new try: P1 now reads with the flag on.
    for (const p of [...pending]) {
      pending.splice(pending.indexOf(p), 1);
      p.resolve(p.path === A ? { rules: [], neverSend: true } : { rules: [] });
    }
    await flush();
    expect(store.isReady('d1', B)).toBe(true);
    expect(store.neverSend('d1')).toBe(true);
    expect(writes).toHaveLength(1);
    expect(writes[0]!.path).toBe(B);
    expect(writes[0]!.ignores.neverSend).toBe(true);
    expect(writes.filter((w) => w.path === A)).toEqual([]);
  });

  it('the user setting the flag makes the doc known even while the old path stays unreadable', async () => {
    const store = createIgnoreStore();
    const l = store.load('d1', A);
    await answer(new Error('corrupt'));
    await l;
    const move = store.moveTo('d1', B);
    await flush();
    for (const p of [...pending]) {
      pending.splice(pending.indexOf(p), 1);
      if (p.path === A) p.reject(new Error('corrupt'));
      else p.resolve({ rules: [] });
    }
    await move;
    expect(store.isReady('d1', B)).toBe(false);
    const set = store.setNeverSend('d1', B, false);
    await flush();
    for (const p of [...pending]) {
      pending.splice(pending.indexOf(p), 1);
      if (p.path === A) p.reject(new Error('corrupt'));
      else p.resolve({ rules: [] });
    }
    await set;
    await flush();
    expect(store.isReady('d1', B)).toBe(true);
    expect(store.neverSend('d1')).toBe(false);
  });

  it('is unknown (not merely off) while the read for a new path is pending', async () => {
    const store = createIgnoreStore();
    await savedAt(store, 'd1', A);
    expect(store.isUnknown('d1')).toBe(false);
    const move = store.moveTo('d1', B);
    expect(store.isUnknown('d1')).toBe(true);
    await answer({ rules: [] });
    await move;
    expect(store.isUnknown('d1')).toBe(false);
  });
});

describe('writes of one document', () => {
  const A = 'C:\\n\\a.md';
  it('go out one at a time, in order, and the last state wins', async () => {
    const order: Array<{ rules: string[] }> = [];
    let release: (() => void) | undefined;
    let inFlight = 0;
    let maxInFlight = 0;
    mockIPC(async (cmd, args) => {
      if (cmd === 'suggest_ignores_get') return { rules: [] };
      if (cmd === 'suggest_ignores_set') {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        if (!release) await new Promise<void>((r) => (release = r));
        order.push((args as { ignores: { rules: string[] } }).ignores);
        inFlight--;
      }
      return null;
    });
    const store = createIgnoreStore();
    await store.load('d1', A);
    const one = store.ignoreRule('d1', A, 'a.a');
    await new Promise((r) => setTimeout(r, 0));
    const two = store.ignoreRule('d1', A, 'b.b');
    const three = store.ignoreRule('d1', A, 'c.c');
    await new Promise((r) => setTimeout(r, 0));
    expect(maxInFlight).toBe(1);
    release!();
    await Promise.all([one, two, three]);
    expect(maxInFlight).toBe(1);
    expect(order.at(-1)!.rules.sort()).toEqual(['a.a', 'b.b', 'c.c']);
    expect(order.length).toBeLessThanOrEqual(2);
  });

  it('a write that failed is tried again by the next caller', async () => {
    let fail = true;
    const stored: Array<{ rules: string[] }> = [];
    mockIPC((cmd, args) => {
      if (cmd === 'suggest_ignores_get') return { rules: [] };
      if (cmd === 'suggest_ignores_set') {
        if (fail) throw new Error('disk full');
        stored.push((args as { ignores: { rules: string[] } }).ignores);
      }
      return null;
    });
    const store = createIgnoreStore();
    await store.load('d1', A);
    await store.ignoreRule('d1', A, 'a.a');
    expect(stored).toEqual([]);
    fail = false;
    await store.load('d1', A);
    expect(stored.at(-1)!.rules).toEqual(['a.a']);
  });
});

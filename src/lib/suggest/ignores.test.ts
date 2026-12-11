import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createIgnoreStore } from './ignores';

/** A stand-in for the sidecar files: path to the rules stored for it. */
let disk: Map<string, string[]>;
let calls: Array<[string, unknown]>;
beforeEach(() => {
  disk = new Map();
  calls = [];
  mockIPC((cmd, args) => {
    calls.push([cmd, args]);
    const a = args as { path: string; ignores?: { rules: string[] } };
    if (cmd === 'suggest_ignores_get') return { rules: disk.get(a.path) ?? [] };
    if (cmd === 'suggest_ignores_set') {
      disk.set(a.path, a.ignores!.rules);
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

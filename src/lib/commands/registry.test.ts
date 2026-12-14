import { afterEach, describe, expect, it, vi } from 'vitest';
import { all, execute, get, platformOf, register, setContextProvider, subscribe, type Command } from './registry';

const cleanups: Array<() => void> = [];
function reg(cmd: Command) {
  const off = register(cmd);
  cleanups.push(off);
  return off;
}

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  setContextProvider(() => ({ platform: 'win' }));
});

describe('registry', () => {
  it('throws when registering a duplicate id', () => {
    reg({ id: 'a.one', title: 'a', run: () => {} });
    expect(() => register({ id: 'a.one', title: 'b', run: () => {} })).toThrow(/a\.one/);
  });

  it('runs a command and returns true, passing context and arg', async () => {
    const run = vi.fn();
    reg({ id: 'a.run', title: 'a', run });
    expect(await execute('a.run', 42)).toBe(true);
    expect(run).toHaveBeenCalledWith({ platform: 'win' }, 42);
  });

  it('awaits async commands', async () => {
    let done = false;
    reg({ id: 'a.async', title: 'a', run: async () => { await Promise.resolve(); done = true; } });
    await execute('a.async');
    expect(done).toBe(true);
  });

  it('execute of a disabled command is a no-op returning false', async () => {
    const run = vi.fn();
    reg({ id: 'a.dis', title: 'a', enabled: () => false, run });
    expect(await execute('a.dis')).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('execute of a hidden command or unknown id returns false', async () => {
    const run = vi.fn();
    reg({ id: 'a.hid', title: 'a', when: () => false, run });
    expect(await execute('a.hid')).toBe(false);
    expect(await execute('nope')).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('uses the context provider', async () => {
    setContextProvider(() => ({ platform: 'mac' }));
    const when = vi.fn(() => true);
    reg({ id: 'a.ctx', title: 'a', when, run: () => {} });
    await execute('a.ctx');
    expect(when).toHaveBeenCalledWith({ platform: 'mac' });
  });

  it('all/get reflect registration; unregister removes and allows re-register', () => {
    const off = reg({ id: 'a.x', title: 'a', run: () => {} });
    expect(get('a.x')?.id).toBe('a.x');
    expect(all().some((c) => c.id === 'a.x')).toBe(true);
    off();
    expect(get('a.x')).toBeUndefined();
    reg({ id: 'a.x', title: 'a', run: () => {} });
  });

  it('subscribe fires on register and unregister', () => {
    const l = vi.fn();
    const unsub = subscribe(l);
    const off = reg({ id: 'a.sub', title: 'a', run: () => {} });
    expect(l).toHaveBeenCalledTimes(1);
    off();
    expect(l).toHaveBeenCalledTimes(2);
    unsub();
    reg({ id: 'a.sub2', title: 'a', run: () => {} });
    expect(l).toHaveBeenCalledTimes(2);
  });
});

describe('platformOf', () => {
  it('reads macOS from the WebKit user agent and everything else as Ctrl-based', () => {
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)')).toBe('mac');
    expect(platformOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Edg/131.0')).toBe('win');
    expect(platformOf('Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)')).toBe('win');
    expect(platformOf('')).toBe('win');
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { register, setContextProvider } from './registry';
import { bindKeys, effectiveKeys, findConflicts, formatKeys, parseCount, setKeyOverrides } from './keymap';

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  setKeyOverrides({});
  setContextProvider(() => ({ platform: 'win' }));
});

function cmd(id: string, keys?: string[], extra: Partial<Parameters<typeof register>[0]> = {}) {
  const run = vi.fn();
  cleanups.push(register({ id, title: id, keys, run, ...extra }));
  return run;
}

function press(target: EventTarget, init: KeyboardEventInit) {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

describe('formatKeys', () => {
  it('formats for windows', () => {
    expect(formatKeys(['Mod-b'], 'win')).toBe('Ctrl+B');
    expect(formatKeys(['Shift-Mod-s'], 'win')).toBe('Ctrl+Shift+S');
    expect(formatKeys(['Alt-q'], 'win')).toBe('Alt+Q');
    expect(formatKeys(['F11'], 'win')).toBe('F11');
    expect(formatKeys(['Mod-\\'], 'win')).toBe('Ctrl+\\');
  });
  it('formats for mac', () => {
    expect(formatKeys(['Mod-b'], 'mac')).toBe('⌘B');
    expect(formatKeys(['Shift-Mod-s'], 'mac')).toBe('⇧⌘S');
  });
  it('uses only the first binding; empty gives empty string', () => {
    expect(formatKeys(['Mod-b', 'Mod-i'], 'win')).toBe('Ctrl+B');
    expect(formatKeys([], 'win')).toBe('');
  });
});

describe('bindKeys', () => {
  it('maps Mod-b to Ctrl on Windows and prevents default', () => {
    const run = cmd('t.bold', ['Mod-b']);
    const off = bindKeys(window);
    const e = press(document.body, { key: 'b', ctrlKey: true });
    expect(run).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(true);
    off();
  });

  it('does not treat Meta as Mod on Windows', () => {
    const run = cmd('t.bold', ['Mod-b']);
    const off = bindKeys(window);
    press(document.body, { key: 'b', metaKey: true });
    expect(run).not.toHaveBeenCalled();
    off();
  });

  it('maps Mod to Meta on mac', () => {
    setContextProvider(() => ({ platform: 'mac' }));
    const run = cmd('t.bold', ['Mod-b']);
    const off = bindKeys(window);
    press(document.body, { key: 'b', metaKey: true });
    press(document.body, { key: 'b', ctrlKey: true });
    expect(run).toHaveBeenCalledTimes(1);
    off();
  });

  it('requires exact modifiers and normalises order', () => {
    const run = cmd('t.save', ['Mod-Shift-s']);
    const off = bindKeys(window);
    press(document.body, { key: 'S', ctrlKey: true, shiftKey: true });
    expect(run).toHaveBeenCalledTimes(1);
    press(document.body, { key: 's', ctrlKey: true });
    expect(run).toHaveBeenCalledTimes(1);
    off();
  });

  it('matches plain function keys', () => {
    const run = cmd('t.fs', ['F11']);
    const off = bindKeys(window);
    press(document.body, { key: 'F11' });
    expect(run).toHaveBeenCalledTimes(1);
    off();
  });

  it('ignores defaultPrevented and IME composition events', () => {
    const run = cmd('t.bold', ['Mod-b']);
    const off = bindKeys(window);
    press(document.body, { key: 'b', ctrlKey: true, isComposing: true });
    const pre = (e: Event) => e.preventDefault();
    document.body.addEventListener('keydown', pre);
    press(document.body, { key: 'b', ctrlKey: true });
    document.body.removeEventListener('keydown', pre);
    expect(run).not.toHaveBeenCalled();
    off();
  });

  it('does not preventDefault for disabled commands', () => {
    const run = cmd('t.dis', ['Mod-b'], { enabled: () => false });
    const off = bindKeys(window);
    const e = press(document.body, { key: 'b', ctrlKey: true });
    expect(run).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
    off();
  });

  it('stops listening after the returned cleanup', () => {
    const run = cmd('t.bold', ['Mod-b']);
    bindKeys(window)();
    press(document.body, { key: 'b', ctrlKey: true });
    expect(run).not.toHaveBeenCalled();
  });

  it('works on an HTMLElement target', () => {
    const el = document.createElement('div');
    const run = cmd('t.bold', ['Mod-b']);
    const off = bindKeys(el);
    press(el, { key: 'b', ctrlKey: true });
    expect(run).toHaveBeenCalledTimes(1);
    off();
  });
});

describe('physical key matching', () => {
  const cases: Array<[string, KeyboardEventInit, boolean?]> = [
    ['Mod-Shift-8', { key: '*', code: 'Digit8', ctrlKey: true, shiftKey: true }],
    ['Mod-Shift-.', { key: '>', code: 'Period', ctrlKey: true, shiftKey: true }],
    ['Mod-`', { key: '`', code: 'Backquote', ctrlKey: true }],
    ['Mod-=', { key: '=', code: 'Equal', ctrlKey: true }],
    ['Mod-Alt-0', { key: '0', code: 'Digit0', ctrlKey: true, altKey: true }],
    ['Mod-Space', { key: ' ', code: 'Space', ctrlKey: true }],
  ];
  for (const [k, init] of cases) {
    it(`fires ${k}`, () => {
      const run = cmd('t.p', [k]);
      const off = bindKeys(window);
      press(document.body, init);
      expect(run).toHaveBeenCalledTimes(1);
      off();
    });
  }
  it('fires Alt-q on mac where e.key is a composed character', () => {
    setContextProvider(() => ({ platform: 'mac' }));
    const run = cmd('t.q', ['Alt-q']);
    const off = bindKeys(window);
    press(document.body, { key: 'œ', code: 'KeyQ', altKey: true });
    expect(run).toHaveBeenCalledTimes(1);
    off();
  });
  it('formats shifted and space bindings', () => {
    expect(formatKeys(['Mod-Shift-8'], 'win')).toBe('Ctrl+Shift+8');
    expect(formatKeys(['Mod-Space'], 'win')).toBe('Ctrl+Space');
  });
});

describe('overrides and conflicts', () => {
  it('user override replaces default; conflict detection returns both ids', () => {
    const a = cmd('t.a', ['Mod-b']);
    const b = cmd('t.b', ['Mod-i']);
    expect(findConflicts()).toEqual([]);
    setKeyOverrides({ 't.b': ['Mod-b'] });
    expect(effectiveKeys('t.b')).toEqual(['Mod-b']);
    expect(effectiveKeys('t.a')).toEqual(['Mod-b']);
    const conflicts = findConflicts();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.ids.sort()).toEqual(['t.a', 't.b']);
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
  });

  it('override replaces defaults so the old key no longer fires', () => {
    const run = cmd('t.a', ['Mod-b']);
    setKeyOverrides({ 't.a': ['Mod-j'] });
    const off = bindKeys(window);
    press(document.body, { key: 'b', ctrlKey: true });
    expect(run).not.toHaveBeenCalled();
    press(document.body, { key: 'j', ctrlKey: true });
    expect(run).toHaveBeenCalledTimes(1);
    off();
  });

  it('empty array unbinds', () => {
    cmd('t.a', ['Mod-b']);
    setKeyOverrides({ 't.a': [] });
    expect(effectiveKeys('t.a')).toEqual([]);
  });

  it('conflicts compare normalised keys', () => {
    cmd('t.a', ['Shift-Mod-s']);
    cmd('t.b', ['Mod-Shift-s']);
    expect(findConflicts()).toHaveLength(1);
  });
});

describe('key dispatch cost', () => {
  it('typing a plain letter parses no chord once the index is built', () => {
    for (let i = 0; i < 60; i++) cmd(`t.many${i}`, [`Mod-Shift-${String.fromCharCode(97 + (i % 26))}`, `Alt-${i % 10}`]);
    const off = bindKeys(window);
    press(document.body, { key: 'a', ctrlKey: true, shiftKey: true }); // builds the index
    const built = parseCount();
    for (const key of 'hello world') press(document.body, { key });
    expect(parseCount()).toBe(built);
    off();
  });
});

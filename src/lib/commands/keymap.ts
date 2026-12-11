import { isAltSuppressed } from '../shell/altGuard';
import { isModalOpen } from '../state/modal';
import { all, execute, get, getContext } from './registry';

type Platform = 'win' | 'mac';

interface Chord {
  mod: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  key: string; // lowercased
}

const MOD_ORDER = ['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'] as const;
const MOD_NAMES: Record<string, (typeof MOD_ORDER)[number]> = {
  mod: 'Mod',
  ctrl: 'Ctrl',
  control: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Meta',
  cmd: 'Meta',
};

let overrides: Record<string, string[]> = {};

function parse(keys: string): Chord {
  // The key itself is the last segment; a trailing '-' key (e.g. "Mod--") is handled by splitting on the last separator.
  const idx = keys.length > 1 ? keys.lastIndexOf('-', keys.length - 2) : -1;
  const key = idx === -1 ? keys : keys.slice(idx + 1);
  const mods = idx === -1 ? [] : keys.slice(0, idx).split('-');
  const chord: Chord = { mod: false, ctrl: false, alt: false, shift: false, meta: false, key: key.toLowerCase() };
  for (const m of mods) {
    const name = MOD_NAMES[m.toLowerCase()];
    if (name === 'Mod') chord.mod = true;
    else if (name === 'Ctrl') chord.ctrl = true;
    else if (name === 'Alt') chord.alt = true;
    else if (name === 'Shift') chord.shift = true;
    else if (name === 'Meta') chord.meta = true;
  }
  return chord;
}

function normalise(keys: string): string {
  const c = parse(keys);
  const parts: string[] = [];
  for (const m of MOD_ORDER) if (c[m.toLowerCase() as 'mod']) parts.push(m);
  parts.push(c.key);
  return parts.join('-');
}

const PUNCT_CODES: Record<string, string> = {
  '.': 'Period', ',': 'Comma', '`': 'Backquote', '=': 'Equal', '-': 'Minus', '\\': 'Backslash',
  '/': 'Slash', ';': 'Semicolon', "'": 'Quote', '[': 'BracketLeft', ']': 'BracketRight', space: 'Space',
};

// Layout-independent match against the physical key, for shifted/Alt combos where e.key changes.
function matchesCode(key: string, e: KeyboardEvent): boolean {
  if (/^[a-z]$/.test(key)) return !/^[a-z]$/i.test(e.key) && e.code === 'Key' + key.toUpperCase();
  if (/^[0-9]$/.test(key)) return e.code === 'Digit' + key;
  const code = PUNCT_CODES[key];
  return code !== undefined && e.code === code;
}

function matches(c: Chord, e: KeyboardEvent, platform: Platform): boolean {
  const wantCtrl = c.ctrl || (c.mod && platform === 'win');
  const wantMeta = c.meta || (c.mod && platform === 'mac');
  return (
    e.ctrlKey === wantCtrl &&
    e.metaKey === wantMeta &&
    e.altKey === c.alt &&
    e.shiftKey === c.shift &&
    (e.key.toLowerCase() === c.key || (c.key === 'space' && e.key === ' ') || matchesCode(c.key, e))
  );
}

export function setKeyOverrides(next: Record<string, string[]>): void {
  overrides = { ...next };
}

export function effectiveKeys(id: string): string[] {
  if (Object.prototype.hasOwnProperty.call(overrides, id)) return overrides[id] ?? [];
  return get(id)?.keys ?? [];
}

export function findConflicts(): Array<{ keys: string; ids: string[] }> {
  const byKey = new Map<string, Set<string>>();
  for (const cmd of all()) {
    for (const k of effectiveKeys(cmd.id)) {
      const n = normalise(k);
      if (!byKey.has(n)) byKey.set(n, new Set());
      byKey.get(n)!.add(cmd.id);
    }
  }
  const out: Array<{ keys: string; ids: string[] }> = [];
  for (const [keys, ids] of byKey) if (ids.size > 1) out.push({ keys, ids: [...ids] });
  return out;
}

const SYMBOLS: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' };

export function formatKeys(keys: string[], platform: Platform): string {
  if (keys.length === 0) return '';
  const c = parse(keys[0] ?? '');
  const key = c.key.length === 1 ? c.key.toUpperCase() : c.key.charAt(0).toUpperCase() + c.key.slice(1);
  const present = MOD_ORDER.filter((m) => c[m.toLowerCase() as 'mod']);
  if (platform === 'mac') {
    // macOS order: Ctrl, Alt, Shift, Cmd
    const order = ['Ctrl', 'Alt', 'Shift', 'Mod', 'Meta'];
    return (
      order
        .filter((m) => present.includes(m as (typeof MOD_ORDER)[number]))
        .map((m) => SYMBOLS[m])
        .join('') + key
    );
  }
  const names: Record<string, string> = { Mod: 'Ctrl', Ctrl: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Win' };
  const order = ['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'];
  const mods = order.filter((m) => present.includes(m as (typeof MOD_ORDER)[number])).map((m) => names[m]);
  return [...new Set(mods), key].join('+');
}

export function bindKeys(target: HTMLElement | Window): () => void {
  const handler = (ev: Event): void => {
    const e = ev as KeyboardEvent;
    if (e.defaultPrevented || e.isComposing || isModalOpen()) return;
    // The Snap Layouts helper taps Alt on its own; that tap is not a key press of the user's.
    if (e.key === 'Alt' && isAltSuppressed()) return;
    const { platform } = getContext();
    for (const cmd of all()) {
      for (const k of effectiveKeys(cmd.id)) {
        if (!matches(parse(k), e, platform)) continue;
        const ctx = getContext();
        if (cmd.when && !cmd.when(ctx)) continue;
        if (cmd.enabled && !cmd.enabled(ctx)) continue;
        e.preventDefault();
        void execute(cmd.id, undefined, 'shortcut');
        return;
      }
    }
  };
  target.addEventListener('keydown', handler);
  return () => target.removeEventListener('keydown', handler);
}

import { isAltSuppressed } from '../shell/altGuard';
import { isModalOpen } from '../state/modal';
import { all, execute, get, getContext, subscribe, type Command } from './registry';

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
/** Bumped when the key table must be rebuilt by an override change; registrations are watched through the registry. */
let overrideVersion = 0;
let parseCalls = 0;
/** How many chords were parsed so far (tests: typing must not parse anything). */
export const parseCount = (): number => parseCalls;

function parse(keys: string): Chord {
  parseCalls++;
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
  overrideVersion++;
}

export function effectiveKeys(id: string): string[] {
  if (Object.prototype.hasOwnProperty.call(overrides, id)) return overrides[id] ?? [];
  return get(id)?.keys ?? [];
}

const MODIFIER_KEYS = new Set(['control', 'shift', 'alt', 'altgraph', 'meta', 'os', 'capslock', 'dead']);

/**
 * The chord a key press spells, in the registry's form (`Mod-Shift-s`), for the shortcut editor. Null while the
 * press is only a modifier, or a key that types text on its own (a letter with no Ctrl, Alt or Win key).
 */
export function chordFromEvent(e: KeyboardEvent, platform: Platform): string | null {
  const name = e.key.toLowerCase();
  if (MODIFIER_KEYS.has(name)) return null;
  let key = name;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3).toLowerCase();
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (key === ' ') key = 'space';
  else if (key.length > 1 && !/^f\d+$/.test(key)) key = name;
  else if (key.length === 1 && !/^[a-z0-9]$/.test(key)) key = Object.entries(PUNCT_CODES).find(([, code]) => code === e.code)?.[0] ?? key;
  const mod = platform === 'mac' ? e.metaKey : e.ctrlKey;
  const parts: string[] = [];
  if (mod) parts.push('Mod');
  if (e.ctrlKey && platform === 'mac') parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey && platform !== 'mac') parts.push('Meta');
  if (parts.every((p) => p === 'Shift') && !/^f\d+$/.test(key)) return null;
  return [...parts, key].join('-');
}

/** The other commands that already use `chord`. */
export function conflictsFor(chord: string, selfId: string): string[] {
  const wanted = normalise(chord);
  return all()
    .filter((c) => c.id !== selfId && effectiveKeys(c.id).some((k) => normalise(k) === wanted))
    .map((c) => c.id);
}

/** The keys to show for a command: its bound keys, or else its display-only hint. */
export function displayKeys(id: string): string[] {
  const keys = effectiveKeys(id);
  return keys.length ? keys : (get(id)?.shortcutHint ?? []);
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

interface Bound {
  order: number;
  cmd: Command;
  chord: Chord;
}

/** The physical key code a chord's key sits on, for the layout-independent fallback. */
function codeOf(key: string): string | undefined {
  if (/^[a-z]$/.test(key)) return 'Key' + key.toUpperCase();
  if (/^[0-9]$/.test(key)) return 'Digit' + key;
  return PUNCT_CODES[key];
}

/** Every bound chord, parsed once and indexed by the key it names and the physical key it sits on. */
function buildIndex(): { byKey: Map<string, Bound[]>; byCode: Map<string, Bound[]> } {
  const byKey = new Map<string, Bound[]>();
  const byCode = new Map<string, Bound[]>();
  let order = 0;
  const add = (map: Map<string, Bound[]>, k: string, b: Bound) => {
    const list = map.get(k);
    if (list) list.push(b);
    else map.set(k, [b]);
  };
  for (const cmd of all()) {
    for (const k of effectiveKeys(cmd.id)) {
      const chord = parse(k);
      const b = { order: order++, cmd, chord };
      add(byKey, chord.key === 'space' ? ' ' : chord.key, b);
      const code = codeOf(chord.key);
      if (code) add(byCode, code, b);
    }
  }
  return { byKey, byCode };
}

export function bindKeys(target: HTMLElement | Window): () => void {
  let index: ReturnType<typeof buildIndex> | null = null;
  let builtFor = -1;
  const stale = subscribe(() => (index = null));
  const handler = (ev: Event): void => {
    const e = ev as KeyboardEvent;
    if (e.defaultPrevented || e.isComposing || isModalOpen()) return;
    // The Snap Layouts helper taps Alt on its own; that tap is not a key press of the user's.
    if (e.key === 'Alt' && isAltSuppressed()) return;
    if (!index || builtFor !== overrideVersion) {
      index = buildIndex();
      builtFor = overrideVersion;
    }
    const { platform } = getContext();
    const found = [...(index.byKey.get(e.key.toLowerCase()) ?? []), ...(index.byCode.get(e.code) ?? [])];
    if (found.length === 0) return;
    found.sort((a, b) => a.order - b.order);
    for (const { cmd, chord } of found) {
      if (!matches(chord, e, platform)) continue;
      const ctx = getContext();
      if (cmd.when && !cmd.when(ctx)) continue;
      if (cmd.enabled && !cmd.enabled(ctx)) continue;
      e.preventDefault();
      void execute(cmd.id, undefined, 'shortcut');
      return;
    }
  };
  target.addEventListener('keydown', handler);
  return () => {
    stale();
    target.removeEventListener('keydown', handler);
  };
}

// The two small algorithms behind the ribbon, kept free of the page so they can be tested alone: how much of
// each group fits in the width there is, and which letter each KeyTip badge shows.

/** How a group is drawn: all of it, without its labels, or folded into one button with a flyout. */
export type Level = 'full' | 'compact' | 'flyout';
export const LEVELS: readonly Level[] = ['full', 'compact', 'flyout'];

export interface GroupFit {
  priority: number;
  /** Measured width of the group at each level. */
  widths: Record<Level, number>;
}

/**
 * Choose a level for every group so the row fits in `available` px. Labels go first (lowest priority group
 * first), and only when that is not enough do groups fold into flyouts, again lowest priority first. Of two
 * groups with the same priority the one further along the row gives way first. Pure arithmetic on widths that
 * were measured once: nothing here reads the page.
 */
export function fitLevels(groups: readonly GroupFit[], available: number, gap = 0): Level[] {
  const levels = groups.map((): Level => 'full');
  const total = () => groups.reduce((sum, g, i) => sum + g.widths[levels[i]!], 0) + gap * Math.max(0, groups.length - 1);
  const order = groups.map((_, i) => i).sort((a, b) => groups[a]!.priority - groups[b]!.priority || b - a);
  for (const step of ['compact', 'flyout'] as const) {
    for (const i of order) {
      if (total() <= available) return levels;
      levels[i] = step;
    }
  }
  return levels;
}

export interface TipEntry {
  id: string;
  /** What the badge is for, already translated: its letters are chosen from here. */
  label: string;
  /** The tip the definition asks for. */
  keyTip?: string;
}

const A_Z = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ALPHANUM = `${A_Z}0123456789`;

/**
 * Give every entry a KeyTip of one or two characters. No tip is the start of another (typing one must never
 * be ambiguous). Requested tips are kept; the rest take the first free letter of their label, then a two
 * letter code. The same entries always get the same tips.
 */
export function assignKeyTips(entries: readonly TipEntry[]): Map<string, string> {
  const out = new Map<string, string>();
  const taken: string[] = [];
  const free = (tip: string) => taken.every((t) => !t.startsWith(tip) && !tip.startsWith(t));
  const take = (id: string, tip: string) => {
    out.set(id, tip);
    taken.push(tip);
  };
  for (const e of entries) {
    const tip = e.keyTip?.toUpperCase();
    if (tip && /^[A-Z0-9]{1,2}$/.test(tip) && free(tip)) take(e.id, tip);
  }
  for (const e of entries) {
    if (out.has(e.id)) continue;
    const letters = [...new Set([...e.label.toUpperCase()].filter((c) => ALPHANUM.includes(c)))];
    let pick = letters.find(free);
    if (!pick) {
      outer: for (const first of letters.length ? [...letters, ...A_Z] : [...A_Z]) {
        for (const second of ALPHANUM) {
          if (free(first + second)) {
            pick = first + second;
            break outer;
          }
        }
      }
    }
    if (pick) take(e.id, pick);
  }
  return out;
}

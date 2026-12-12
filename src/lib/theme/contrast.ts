// WCAG 2 contrast, and the list of pairs every theme must get right: text at 4.5:1, UI at 3:1,
// and a high contrast theme at the stricter levels its name promises.
import { oklchToHex, rgbToOklch } from './oklch';
import type { ThemeDef, UiToken, MdToken, ProseToken } from './schema';

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(r g b / a)` and `rgba(r, g, b, a)`; null for anything else. */
export function parseColor(input: string): Rgba | null {
  const s = input.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (m) {
    let h = m[1]!;
    if (h.length <= 4) h = [...h].map((c) => c + c).join('');
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? Math.round((n(6) / 255) * 100) / 100 : 1 };
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1]!, g: +m[2]!, b: +m[3]!, a };
  }
  return null;
}

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance, 0 (black) to 1 (white). */
export const luminance = ({ r, g, b }: Rgba) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** `top` laid over the opaque `under`. */
export const over = (top: Rgba, under: Rgba): Rgba => ({
  r: top.r * top.a + under.r * (1 - top.a),
  g: top.g * top.a + under.g * (1 - top.a),
  b: top.b * top.a + under.b * (1 - top.a),
  a: 1,
});

/** The WCAG contrast ratio of two colours, 1 to 21. A translucent `a` is taken as laid over `b`. */
export function contrastRatio(a: string, b: string): number {
  const pb = parseColor(b);
  const pa = parseColor(a);
  if (!pa || !pb) throw new Error(`not a colour: ${!pa ? a : b}`);
  const la = luminance(pa.a < 1 ? over(pa, pb) : pa);
  const lb = luminance(pb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export type ContrastToken = UiToken | MdToken | ProseToken;
export interface ContrastCheck {
  fg: string;
  bg: string;
  min: number;
  ratio: number;
  ok: boolean;
  /** What the pair is for. */
  kind: 'text' | 'ui' | 'rule';
}

const SURFACES = ['--bg-editor', '--bg-chrome', '--bg-panel', '--bg-elevated'] as const;
const CODE_SURFACES = ['--md-code-bg', '--prose-code-bg', '--bg-panel'] as const;

/** The selection as it renders over a code background: a fill on the text, laid over the opaque code colour. */
const SELECTION_OVER_CODE = '--selection-over-md-code-bg';
/** The same over the preview's code background (the preview's native selection). */
const SELECTION_OVER_PROSE_CODE = '--selection-over-prose-code-bg';
type PseudoBg = typeof SELECTION_OVER_CODE | typeof SELECTION_OVER_PROSE_CODE;

interface Wanted {
  fg: ContrastToken;
  bg: ContrastToken | PseudoBg;
  min: number;
  kind: ContrastCheck['kind'];
}

/** Every pair a theme has to pass. Text is 4.5:1 and UI 3:1; high contrast themes meet 7:1 and 4.5:1. */
export function contrastChecks(def: ThemeDef): ContrastCheck[] {
  const hc = def.kind === 'hc';
  const text = hc ? 7 : 4.5;
  const ui = hc ? 4.5 : 3;
  const flat = { ...def.colors, ...def.syntax, ...def.preview } as Record<string, string>;
  const wanted: Wanted[] = [];
  const add = (fg: ContrastToken, bgs: ReadonlyArray<ContrastToken | PseudoBg>, min: number, kind: Wanted['kind']) => bgs.forEach((bg) => wanted.push({ fg, bg, min, kind }));

  add('--text-primary', [...SURFACES, '--md-code-bg', '--prose-code-bg'], text, 'text');
  add('--text-muted', [...SURFACES, '--md-code-bg', '--prose-code-bg'], text, 'text');
  add('--md-heading', ['--bg-editor'], text, 'text');
  add('--md-link', ['--bg-editor', '--md-code-bg'], text, 'text');
  add('--md-mark', ['--bg-editor', '--md-code-bg'], text, 'text');
  add('--prose-link', ['--bg-editor', '--prose-code-bg'], text, 'text');
  for (const k of ['keyword', 'string', 'number', 'comment', 'function', 'type', 'property', 'punctuation', 'invalid']) {
    add(`--syntax-${k}` as MdToken, ['--bg-editor', ...CODE_SURFACES], text, 'text');
    add(`--syntax-${k}` as MdToken, ['--selection'], text, 'text');
  }
  add('--close-hover-text', ['--close-hover-bg'], text, 'text');
  add('--text-on-accent', ['--accent'], text, 'text');
  // Signal colours and violet as text, on every surface they appear on.
  for (const k of ['--signal-teal-ink', '--signal-coral-ink', '--signal-amber-ink', '--brand-violet-ink'] as const) add(k, SURFACES, text, 'text');
  // The text colours on the selection: the selection laid over the editor. Over code the layer behind the lines is hidden by
  // the opaque code background, so the selection is drawn on the text itself (codeSelection.ts): over the code colour.
  for (const k of ['--text-primary', '--text-muted', '--md-link', '--prose-link'] as const) add(k, ['--selection'], text, 'text');
  for (const k of ['--text-primary', '--text-muted', '--md-link', '--md-mark'] as const) add(k, [SELECTION_OVER_CODE], text, 'text');
  for (const k of ['keyword', 'string', 'number', 'comment', 'function', 'type', 'property', 'punctuation', 'invalid']) add(`--syntax-${k}` as MdToken, [SELECTION_OVER_CODE, SELECTION_OVER_PROSE_CODE], text, 'text');
  // The preview's native selection (the same token, over the preview's own surfaces).
  for (const k of ['--text-primary', '--text-muted', '--prose-link'] as const) add(k, [SELECTION_OVER_PROSE_CODE], text, 'text');

  for (const k of ['--accent', '--signal-teal', '--signal-coral', '--signal-amber', '--brand-violet'] as const) add(k, SURFACES, ui, 'ui');
  // The edge of a control whose only cue is its edge.
  add('--border-control', SURFACES, ui, 'ui');
  // Rules between things. A quiet divider is allowed to be quiet (A13 fixes Dusk's and Dawn's); a high contrast theme is not.
  if (hc) add('--border-subtle', ['--bg-editor', '--bg-chrome', '--bg-panel', '--bg-elevated'], ui, 'rule');
  if (hc) for (const k of ['--md-quote-bar', '--prose-quote-bar', '--prose-table-rule'] as const) add(k, ['--bg-editor'], ui, 'rule');

  return wanted.map((w) => {
    let ratio = 0;
    try {
      ratio = contrastRatio(flat[w.fg] ?? '', backgroundOf(flat, w.bg));
    } catch {
      ratio = 0;
    }
    return { fg: w.fg.replace(/^--/, ''), bg: w.bg.replace(/^--/, ''), min: w.min, ratio, ok: ratio >= w.min, kind: w.kind };
  });
}

/** The colour a check's background really is: a selection is laid over what it selects, and measured on that blend. */
function backgroundOf(flat: Record<string, string>, bg: string): string {
  if (bg !== '--selection' && bg !== SELECTION_OVER_CODE && bg !== SELECTION_OVER_PROSE_CODE) return flat[bg] ?? '';
  const sel = parseColor(flat['--selection'] ?? '');
  const base = parseColor(flat[bg === '--selection' ? '--bg-editor' : bg === SELECTION_OVER_CODE ? '--md-code-bg' : '--prose-code-bg'] ?? '');
  if (!sel || !base) return flat[bg] ?? '';
  const o = over(sel, base);
  return `rgb(${o.r} ${o.g} ${o.b})`;
}

/** The background colour of a check (`ContrastCheck.bg`, without the dashes) in `def`, as the check measures it. */
export function checkBackground(def: ThemeDef, bg: string): string {
  return backgroundOf({ ...def.colors, ...def.syntax, ...def.preview } as Record<string, string>, `--${bg}`);
}

/** The checks with their results; a theme passes when every one is `ok`. */
export const themeContrast = contrastChecks;

/** The two ends of the scale: what a colour falls back to when no other colour can be read on a background. */
export const BLACK_HEX = '#000000';
export const WHITE_HEX = '#ffffff';
/** Above this relative luminance black text beats white text: the background counts as a light one. */
export const LIGHT_BACKGROUND_LUMINANCE = 0.179;

/** The better of black and white on `bg`. */
export const readableOn = (bg: string): string => (contrastRatio(BLACK_HEX, bg) >= contrastRatio(WHITE_HEX, bg) ? BLACK_HEX : WHITE_HEX);

/**
 * `fg` moved, in OKLCH lightness only and by as little as it takes, until it meets `min` on `bg`: lighter on a dark
 * background, darker on a light one. Its hue and chroma stay as far as sRGB allows (chroma is what gives way near
 * black and white). A colour that already passes comes back unchanged. If the ratio cannot be met the better of
 * black and white is returned.
 */
export function fixContrast(fg: string, bg: string, min: number): string {
  const pf = parseColor(fg);
  const pb = parseColor(bg);
  if (!pf || !pb) return fg;
  if (contrastRatio(fg, bg) >= min) return fg;
  const { l, c, h } = rgbToOklch(pf.r, pf.g, pf.b);
  const ok = (v: string) => contrastRatio(v, bg) >= min;
  const lightBg = luminance(pb.a < 1 ? { ...pb, a: 1 } : pb) > LIGHT_BACKGROUND_LUMINANCE;
  // Away from the background first; the other way only when that cannot work (a mid grey background).
  for (const towards of lightBg ? [0, 1] : [1, 0]) {
    if (!ok(oklchToHex(towards, c, h))) continue;
    let from = l;
    let to = towards;
    for (let i = 0; i < 30; i++) {
      const mid = (from + to) / 2;
      if (ok(oklchToHex(mid, c, h))) to = mid;
      else from = mid;
    }
    return oklchToHex(to, c, h);
  }
  return readableOn(bg);
}

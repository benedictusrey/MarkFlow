// The theme factory: one accent (and, if wanted, a paper and an ink) in, a whole theme out that passes every
// contrast pair the built-in themes pass. Surfaces and text are OKLCH ramps tinted from the accent's hue; the signal
// colours are the accent's hue turned by fixed steps; whatever still misses a pair is moved by `fixContrast`
// (lightness only, hue and chroma kept as far as sRGB allows) and reported, so the Studio can say what it changed.
import { t } from '../i18n/t';
import { builtinTheme } from './builtin';
import { checkBackground, contrastChecks, contrastRatio, fixContrast, LIGHT_BACKGROUND_LUMINANCE, luminance, parseColor, readableOn } from './contrast';
import { hexToOklch, oklchToHex, rgbToHex, rgbToOklch, type Oklch } from './oklch';
import { cleanName, type MdToken, type ProseToken, type ThemeDef, type UiToken } from './schema';

export interface ThemeSeed {
  kind: 'dark' | 'light';
  accent: string;
  /** The editor's background; the other surfaces step away from it. */
  paper?: string;
  /** The main text colour. */
  ink?: string;
  name: string;
}

export interface Generated {
  theme: ThemeDef;
  /** The tokens (without the dashes) `fixContrast` had to move, for the Studio to mark. */
  adjusted: string[];
  /** The pairs that still miss after everything was tried: empty for a theme that can be used. */
  failed: string[];
}

/** What each signal colour means keeps its hue: coral is red-orange, teal is blue-green, amber is yellow-orange (OKLCH degrees). */
const ANCHOR = { coral: 30, teal: 185, amber: 75 } as const;
/** How far the accent may pull a signal colour off its anchor. Beyond this coral would stop being coral. */
const PULL = 25;
/** How far the other code colours sit from the accent's hue. */
const TURN = { violet: 35, type: -25 } as const;

/** Where a surface or text colour sits when no paper or ink is given. */
const DEFAULTS: Record<'dark' | 'light', { editor: number; chroma: number; primary: number; muted: number; signal: number; mark: number }> = {
  dark: { editor: 0.2, chroma: 0.03, primary: 0.93, muted: 0.72, signal: 0.78, mark: 0.76 },
  light: { editor: 0.995, chroma: 0.006, primary: 0.22, muted: 0.45, signal: 0.5, mark: 0.46 },
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const turn = (h: number, by: number) => (((h + by) % 360) + 360) % 360;
/** The shortest signed way round from `from` to `to`, in -180..180. */
const between = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;
/** A signal colour's hue: its anchor, nudged towards the accent's hue by at most `PULL` degrees. */
const signalHue = (anchor: number, accentHue: number) => turn(anchor, Math.max(-PULL, Math.min(PULL, between(anchor, accentHue))));

/** An OKLCH colour from a colour string, or `fallback` when the text is not a colour. */
function read(input: string | undefined, fallback: Oklch): Oklch {
  const p = input === undefined ? null : parseColor(input);
  return p ? rgbToOklch(p.r, p.g, p.b) : fallback;
}

const hexOf = (input: string, fallback: string): string => {
  const p = parseColor(input);
  return p ? rgbToHex(p.r, p.g, p.b) : fallback;
};

/** A colour that black text beats white text on: the same line `fixContrast` draws between light and dark. */
const isLightColour = (hex: string): boolean => luminance(parseColor(hex) ?? { r: 0, g: 0, b: 0, a: 1 }) > LIGHT_BACKGROUND_LUMINANCE;

/** The theme with every pair that misses its minimum fixed, and the tokens that moved. */
export function fixTheme(input: ThemeDef): Generated {
  const theme: ThemeDef = { ...input, colors: { ...input.colors }, syntax: { ...input.syntax }, preview: { ...input.preview } };
  const slot = (token: string): Record<string, string> | null => (token in theme.colors ? theme.colors : token in theme.syntax ? theme.syntax : token in theme.preview ? theme.preview : null);
  const adjusted = new Set<string>();
  const onSelection = (bg: string) => bg === 'selection' || bg.startsWith('selection-over');
  /** Move each failing foreground (the way the checks name it) until it passes; the pairs on the selection are left for `fixOverSelection`. */
  const fixForegrounds = (): void => {
    for (let pass = 0; pass < 8; pass++) {
      const failing = contrastChecks(theme).filter((c) => !c.ok && !onSelection(c.bg));
      if (!failing.length) return;
      let moved = false;
      for (const c of failing) {
        const token = `--${c.fg}`;
        const where = slot(token);
        if (!where) continue;
        // Re-measured: an earlier fix in this pass may have already cured it.
        const bg = checkBackground(theme, c.bg);
        const next = fixContrast(where[token]!, bg, c.min);
        if (next !== where[token]) {
          where[token] = next;
          adjusted.add(c.fg);
          moved = true;
        }
      }
      if (!moved) return;
    }
  };
  /** Where the text is as far as it goes and still misses, move the surface behind it (never the paper, which the user chose). */
  const fixBackgrounds = (): boolean => {
    let moved = false;
    for (const c of contrastChecks(theme).filter((x) => !x.ok)) {
      if (c.bg === 'bg-editor' || onSelection(c.bg)) continue;
      const token = `--${c.bg}`;
      const where = slot(token);
      const fg = slot(`--${c.fg}`)?.[`--${c.fg}`];
      if (!where || !fg) continue;
      const next = fixContrast(where[token]!, fg, c.min);
      if (next !== where[token]) {
        where[token] = next;
        adjusted.add(c.bg);
        moved = true;
      }
    }
    return moved;
  };
  /**
   * Text over the selection: moved as for any pair, but only where that does not break the same text on the surfaces. When it
   * would (a mid-tone paper, a tint of the accent over it), the selection is made fainter instead, below.
   */
  const fixOverSelection = (): void => {
    for (const c of contrastChecks(theme).filter((x) => !x.ok && onSelection(x.bg))) {
      const token = `--${c.fg}`;
      const where = slot(token);
      if (!where) continue;
      const before = where[token]!;
      const next = fixContrast(before, checkBackground(theme, c.bg), c.min);
      if (next === before) continue;
      where[token] = next;
      if (contrastChecks(theme).some((x) => x.fg === c.fg && !x.ok && !onSelection(x.bg))) where[token] = before;
      else adjusted.add(c.fg);
    }
  };
  // A paper in the middle of the scale leaves surfaces that neither dark nor light text can read on: where the text is as far
  // as it goes the surface behind it moves, and a selection tint that text cannot read on is made fainter.
  for (let round = 0; round < 16; round++) {
    fixForegrounds();
    if (fixBackgrounds()) continue;
    fixOverSelection();
    if (!contrastChecks(theme).some((c) => !c.ok)) break;
    if (!fadeSelection(theme)) break;
  }
  // Whatever is left is black or white, whichever reads better.
  for (const c of contrastChecks(theme).filter((x) => !x.ok)) {
    const where = slot(`--${c.fg}`);
    if (!where) continue;
    where[`--${c.fg}`] = readableOn(checkBackground(theme, c.bg));
    adjusted.add(c.fg);
  }
  if (theme.colors['--selection'] !== input.colors['--selection']) adjusted.add('selection');
  const failed = contrastChecks(theme).filter((c) => !c.ok).map((c) => `${c.fg}|${c.bg}`);
  return { theme, adjusted: [...adjusted].filter((tk) => differs(input, theme, tk)), failed };
}

/** Make the selection fainter by one step while a text pair over it misses; true when it changed. */
function fadeSelection(theme: ThemeDef): boolean {
  const sel = parseColor(theme.colors['--selection']);
  if (!sel || sel.a <= 0 || !contrastChecks(theme).some((c) => !c.ok && c.bg.startsWith('selection'))) return false;
  theme.colors['--selection'] = `rgb(${sel.r} ${sel.g} ${sel.b} / ${Math.max(Math.min(sel.a, 0.3) - 0.04, 0).toFixed(2)})`;
  return true;
}

function differs(a: ThemeDef, b: ThemeDef, token: string): boolean {
  const k = `--${token}`;
  const get = (d: ThemeDef) => (d.colors as Record<string, string>)[k] ?? (d.syntax as Record<string, string>)[k] ?? (d.preview as Record<string, string>)[k];
  return get(a) !== get(b);
}

/** A theme from a seed, and what had to be adjusted to make it pass. */
export function generateWithReport(seed: ThemeSeed): Generated {
  const dusk = builtinTheme('dusk')!;
  const dawn = builtinTheme('dawn')!;
  const seedKind = seed.kind === 'light' ? 'light' : 'dark';

  const accentIn = parseColor(seed.accent);
  const fallbackAccent = hexToOklch((seedKind === 'dark' ? dusk : dawn).colors['--accent'])!;
  const accent = accentIn ? rgbToOklch(accentIn.r, accentIn.g, accentIn.b) : fallbackAccent;
  // A grey accent has no hue to tint with: the default accent's hue stands in.
  const hue = accent.c < 0.02 ? fallbackAccent.h : accent.h;

  const paperIn = seed.paper === undefined ? null : parseColor(seed.paper);
  const base: Oklch = paperIn ? rgbToOklch(paperIn.r, paperIn.g, paperIn.b) : { l: DEFAULTS[seedKind].editor, c: DEFAULTS[seedKind].chroma, h: hue };
  const editorHex = paperIn ? rgbToHex(paperIn.r, paperIn.g, paperIn.b) : oklchToHex(base.l, base.c, base.h);
  // What the surface is, not what the seed called it: a pale paper under a dark seed still needs dark text.
  const polarity: 'dark' | 'light' = isLightColour(editorHex) ? 'light' : 'dark';
  const D = DEFAULTS[polarity];
  const tint = Math.min(base.c, 0.06);
  const surface = (dl: number) => oklchToHex(clamp01(base.l + dl), tint, base.h);

  let chrome: string, panel: string, elevated: string, subtle: string;
  if (polarity === 'dark') {
    // Away from the middle, so every step stays a surface white text can read on.
    const up = base.l <= 0.3 ? 1 : -1;
    chrome = surface(-0.035);
    panel = surface(up * 0.03);
    elevated = surface(up * 0.07);
    subtle = surface(up * 0.12);
  } else {
    const pale = base.l >= 0.9;
    chrome = surface(pale ? -0.04 : 0.04);
    panel = surface(pale ? -0.02 : 0.02);
    elevated = surface(pale ? 0.02 : 0.05);
    subtle = surface(pale ? -0.09 : 0.1);
  }

  const inkIn = seed.ink === undefined ? null : parseColor(seed.ink);
  const ink: Oklch = inkIn ? rgbToOklch(inkIn.r, inkIn.g, inkIn.b) : { l: D.primary, c: base.c > 0 ? Math.min(0.02, tint) : 0, h: base.h };
  const primary = inkIn ? rgbToHex(inkIn.r, inkIn.g, inkIn.b) : oklchToHex(ink.l, ink.c, ink.h);
  const muted = inkIn ? oklchToHex(ink.l + (base.l - ink.l) * 0.3, ink.c, ink.h) : oklchToHex(D.muted, Math.min(0.025, tint), base.h);

  const accentHex = accentIn ? rgbToHex(accentIn.r, accentIn.g, accentIn.b) : (seedKind === 'dark' ? dusk : dawn).colors['--accent'];
  const signal = (anchor: number) => oklchToHex(D.signal, polarity === 'dark' ? 0.11 : 0.12, signalHue(anchor, hue));
  const teal = signal(ANCHOR.teal);
  const coral = signal(ANCHOR.coral);
  const amber = signal(ANCHOR.amber);
  // The brand violet is the brand's, not the accent's.
  const brand = (polarity === 'dark' ? dusk : dawn).colors;
  // Text on a fill: the paper or the ink, whichever reads better on it.
  const onColour = (bg: string) => (contrastRatio(editorHex, bg) >= contrastRatio(primary, bg) ? editorHex : primary);

  const linkChroma = Math.min(Math.max(accent.c, 0.04), 0.16);
  const link = oklchToHex(D.mark, linkChroma, hue);
  const sel = parseColor(accentHex)!;
  const code = (by: number, c = 0.13, l = D.mark) => oklchToHex(l, c, turn(hue, by));
  const codeSignal = (anchor: number, c = 0.13) => oklchToHex(D.mark, c, signalHue(anchor, hue));
  const shadows = (polarity === 'dark' ? dusk : dawn).colors;

  const colors: Record<UiToken, string> = {
    '--bg-editor': editorHex,
    '--bg-chrome': chrome,
    '--bg-panel': panel,
    '--bg-elevated': elevated,
    '--border-subtle': subtle,
    '--border-control': oklchToHex(polarity === 'dark' ? 0.6 : 0.58, 0.02, base.h),
    '--text-primary': primary,
    '--text-muted': muted,
    '--accent': accentHex,
    '--text-on-accent': onColour(accentHex),
    '--signal-teal': teal,
    '--signal-coral': coral,
    '--signal-amber': amber,
    '--brand-violet': brand['--brand-violet'],
    '--signal-teal-ink': teal,
    '--signal-coral-ink': coral,
    '--signal-amber-ink': amber,
    '--brand-violet-ink': brand['--brand-violet-ink'],
    '--close-hover-bg': coral,
    '--close-hover-text': onColour(coral),
    '--shadow-popover': shadows['--shadow-popover'],
    '--shadow-raised': shadows['--shadow-raised'],
    '--scrim': shadows['--scrim'],
    '--selection': `rgb(${sel.r} ${sel.g} ${sel.b} / 0.25)`,
  };
  const syntax: Record<MdToken, string> = {
    '--md-heading': primary,
    '--md-link': link,
    '--md-mark': muted,
    '--md-code-bg': panel,
    '--md-quote-bar': subtle,
    '--syntax-keyword': code(TURN.violet),
    '--syntax-string': codeSignal(ANCHOR.teal),
    '--syntax-number': codeSignal(ANCHOR.amber),
    '--syntax-comment': oklchToHex(D.muted - 0.02, 0.02, base.h),
    '--syntax-function': code(0),
    '--syntax-type': code(TURN.type),
    '--syntax-property': code(0, 0.07, Math.min(0.9, D.mark + 0.04)),
    '--syntax-punctuation': muted,
    '--syntax-invalid': codeSignal(ANCHOR.coral),
  };
  const preview: Record<ProseToken, string> = {
    '--prose-link': link,
    '--prose-quote-bar': subtle,
    '--prose-code-bg': panel,
    '--prose-table-rule': subtle,
  };

  const name = cleanName(seed.name) || t('studio.defaultName');
  const kind: ThemeDef['kind'] = polarity;
  return fixTheme({ name, kind, colors, syntax, preview });
}

/** A theme from a seed that passes every contrast check. */
export const generateTheme = (seed: ThemeSeed): ThemeDef => generateWithReport(seed).theme;

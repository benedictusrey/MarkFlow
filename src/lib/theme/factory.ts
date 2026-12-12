// The theme factory: one accent (and, if wanted, a paper and an ink) in, a whole theme out that passes every
// contrast pair the built-in themes pass. Surfaces and text are OKLCH ramps tinted from the accent's hue; the signal
// colours are the accent's hue turned by fixed steps; whatever still misses a pair is moved by `fixContrast`
// (lightness only, hue and chroma kept as far as sRGB allows) and reported, so the Studio can say what it changed.
import { t } from '../i18n/t';
import { builtinTheme } from './builtin';
import { checkBackground, contrastChecks, contrastRatio, fixContrast, luminance, parseColor } from './contrast';
import { hexToOklch, oklchToHex, rgbToHex, rgbToOklch, type Oklch } from './oklch';
import type { MdToken, ProseToken, ThemeDef, UiToken } from './schema';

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
}

/** How far each signal colour's hue sits from the accent's: the same turns Dusk has between its accent and its signals. */
const TURN = { teal: -80, coral: 120, amber: 175, violet: 35, type: -25 } as const;

/** Where a surface or text colour sits when no paper or ink is given. */
const DEFAULTS: Record<'dark' | 'light', { editor: number; chroma: number; primary: number; muted: number; signal: number; mark: number }> = {
  dark: { editor: 0.2, chroma: 0.03, primary: 0.93, muted: 0.72, signal: 0.78, mark: 0.76 },
  light: { editor: 0.995, chroma: 0.006, primary: 0.22, muted: 0.45, signal: 0.5, mark: 0.46 },
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const turn = (h: number, by: number) => (((h + by) % 360) + 360) % 360;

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
const isLightColour = (hex: string): boolean => luminance(parseColor(hex) ?? { r: 0, g: 0, b: 0, a: 1 }) > 0.179;

/** The theme with every pair that misses its minimum fixed, and the tokens that moved. */
export function fixTheme(input: ThemeDef): Generated {
  const theme: ThemeDef = { ...input, colors: { ...input.colors }, syntax: { ...input.syntax }, preview: { ...input.preview } };
  const slot = (token: string): Record<string, string> | null => (token in theme.colors ? theme.colors : token in theme.syntax ? theme.syntax : token in theme.preview ? theme.preview : null);
  const adjusted = new Set<string>();
  for (let pass = 0; pass < 8; pass++) {
    const failing = contrastChecks(theme).filter((c) => !c.ok);
    if (!failing.length) break;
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
    if (!moved) break;
  }
  return { theme, adjusted: [...adjusted].filter((tk) => differs(input, theme, tk)) };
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
  const signalHue = (by: number) => turn(hue, by);
  const signal = (by: number) => oklchToHex(D.signal, polarity === 'dark' ? 0.11 : 0.12, signalHue(by));
  const teal = signal(TURN.teal);
  const coral = signal(TURN.coral);
  const amber = signal(TURN.amber);
  // The brand violet is the brand's, not the accent's.
  const brand = (polarity === 'dark' ? dusk : dawn).colors;
  // Text on a fill: the paper or the ink, whichever reads better on it.
  const onColour = (bg: string) => (contrastRatio(editorHex, bg) >= contrastRatio(primary, bg) ? editorHex : primary);

  const linkChroma = Math.min(Math.max(accent.c, 0.04), 0.16);
  const link = oklchToHex(D.mark, linkChroma, hue);
  const sel = parseColor(accentHex)!;
  const code = (by: number, c = 0.13, l = D.mark) => oklchToHex(l, c, turn(hue, by));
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
    '--syntax-string': code(TURN.teal),
    '--syntax-number': code(TURN.amber),
    '--syntax-comment': oklchToHex(D.muted - 0.02, 0.02, base.h),
    '--syntax-function': code(0),
    '--syntax-type': code(TURN.type),
    '--syntax-property': code(0, 0.07, Math.min(0.9, D.mark + 0.04)),
    '--syntax-punctuation': muted,
    '--syntax-invalid': code(TURN.coral, 0.13),
  };
  const preview: Record<ProseToken, string> = {
    '--prose-link': link,
    '--prose-quote-bar': subtle,
    '--prose-code-bg': panel,
    '--prose-table-rule': subtle,
  };

  const name = seed.name.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60) || t('studio.defaultName');
  const kind: ThemeDef['kind'] = polarity;
  return fixTheme({ name, kind, colors, syntax, preview });
}

/** A theme from a seed that passes every contrast check. */
export const generateTheme = (seed: ThemeSeed): ThemeDef => generateWithReport(seed).theme;

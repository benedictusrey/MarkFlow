// What a theme is. Every token is the name of a CSS custom property, so a theme file is a list of
// `--name: value` pairs and applying it is writing them to :root. Nothing else about a theme exists.

/**
 * The chrome, the surfaces, the ribbon colours and the window close button.
 * `border-subtle` is for quiet dividers; `border-control` is the edge of anything whose only cue is its edge (3:1).
 * The `*-ink` colours are the signal colours and brand violet as text (4.5:1); the plain ones stay for fills and icons.
 */
export const UI_TOKENS = [
  '--bg-editor',
  '--bg-chrome',
  '--bg-panel',
  '--bg-elevated',
  '--border-subtle',
  '--border-control',
  '--text-primary',
  '--text-muted',
  '--accent',
  '--text-on-accent',
  '--signal-teal',
  '--signal-coral',
  '--signal-amber',
  '--brand-violet',
  '--signal-teal-ink',
  '--signal-coral-ink',
  '--signal-amber-ink',
  '--brand-violet-ink',
  '--close-hover-bg',
  '--close-hover-text',
  '--shadow-popover',
  '--shadow-raised',
  '--scrim',
  '--selection',
] as const;

/** What the writing surface and code blocks use: the live styled Markdown, and the code highlight colours. */
export const MD_TOKENS = [
  '--md-heading',
  '--md-link',
  '--md-mark',
  '--md-code-bg',
  '--md-quote-bar',
  '--syntax-keyword',
  '--syntax-string',
  '--syntax-number',
  '--syntax-comment',
  '--syntax-function',
  '--syntax-type',
  '--syntax-property',
  '--syntax-punctuation',
  '--syntax-invalid',
] as const;

/** The reading surface (Preview). */
export const PROSE_TOKENS = ['--prose-link', '--prose-quote-bar', '--prose-code-bg', '--prose-table-rule'] as const;

export type UiToken = (typeof UI_TOKENS)[number];
export type MdToken = (typeof MD_TOKENS)[number];
export type ProseToken = (typeof PROSE_TOKENS)[number];
export type ThemeKind = 'dark' | 'light' | 'hc';

export interface ThemeDef {
  /** The name people see; a built-in theme's gallery label comes from the string table instead. */
  name: string;
  kind: ThemeKind;
  colors: Record<UiToken, string>;
  syntax: Record<MdToken, string>;
  preview: Record<ProseToken, string>;
}

export const THEME_KINDS: readonly ThemeKind[] = ['dark', 'light', 'hc'];

/** The tokens that hold a shadow; every other token holds a colour. */
export const SHADOW_TOKENS: readonly string[] = ['--shadow-popover', '--shadow-raised'];
/** The longest theme name. */
export const MAX_NAME = 60;
const MAX_VALUE = 200;

const isNumber = (s: string): boolean => /^-?(\d+\.?\d*|\.\d+)$/.test(s);
const isArg = (s: string): boolean => isNumber(s.replace(/(%|deg)$/, ''));

/** A colour: `#` and 3, 4, 6 or 8 hex digits, `transparent`, or `rgb()`, `rgba()`, `hsl()`, `hsla()` with numbers only. The same rule the backend applies. */
export function isColour(v: string): boolean {
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) return true;
  if (v.toLowerCase() === 'transparent') return true;
  const m = /^(rgb|rgba|hsl|hsla)\(([^()]*)\)$/i.exec(v);
  if (!m) return false;
  const args = m[2]!.split(/[,/\s]+/).filter(Boolean);
  return args.length >= 3 && args.length <= 4 && args.every(isArg);
}

const isLength = (s: string): boolean => isNumber(s.replace(/px$/, ''));

/** Split at `sep` where no bracket is open; null when the brackets do not balance. */
function splitTop(s: string, sep: RegExp): string[] | null {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '(') depth++;
    else if (c === ')') {
      if (--depth < 0) return null;
    } else if (depth === 0 && sep.test(c)) {
      if (i > from) parts.push(s.slice(from, i));
      from = i + 1;
    }
  }
  if (depth !== 0) return null;
  if (from < s.length) parts.push(s.slice(from));
  return parts;
}

/** A shadow: `none`, or layers split by commas, each 2 to 4 lengths, an optional `inset` and one colour at an end. */
export function isShadow(v: string): boolean {
  if (v.trim() === 'none') return true;
  const layers = splitTop(v, /,/);
  if (!layers || !layers.length) return false;
  return layers.every((layer) => {
    const tokens = splitTop(layer, /\s/);
    if (!tokens) return false;
    const insets = tokens.filter((x) => x === 'inset').length;
    const rest = tokens.filter((x) => x !== 'inset');
    const colours = rest.flatMap((x, i) => (isColour(x) ? [i] : []));
    const lengths = rest.filter(isLength).length;
    return insets <= 1 && colours.length === 1 && (colours[0] === 0 || colours[0] === rest.length - 1) && lengths >= 2 && lengths <= 4 && colours.length + lengths === rest.length;
  });
}

/** A value for `token` that is safe to write into a rule: a shadow for the shadow tokens, a colour for every other. */
export const isTokenValue = (token: string, v: unknown): v is string => {
  if (typeof v !== 'string' || v.length === 0 || [...v].length > MAX_VALUE || v.trim() !== v || HIDDEN.test(v)) return false;
  return SHADOW_TOKENS.includes(token) ? isShadow(v) : isColour(v);
};

/** A value that is safe to write into a rule when its token is not known: a colour or a shadow. */
export const isSafeValue = (v: unknown): v is string => typeof v === 'string' && (isTokenValue('--accent', v) || isTokenValue('--shadow-popover', v));

/** Control characters, bidi controls, zero-width characters and the byte order mark: nothing a name or value may hold. */
export const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;

/** A name made fit to use: hidden characters become spaces, at most 60 characters; empty when nothing is left. */
export const cleanName = (n: string): string => [...n.replace(new RegExp(HIDDEN.source, 'g'), ' ').trim()].slice(0, MAX_NAME).join('').trim();

/** A name people can read: 1 to 60 characters, no control characters. */
export const isThemeName = (n: unknown): n is string => typeof n === 'string' && n.trim().length > 0 && [...n].length <= MAX_NAME && !HIDDEN.test(n);

function section(obj: unknown, label: string, tokens: readonly string[], out: string[]): void {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    out.push(`${label} must be an object`);
    return;
  }
  const rec = obj as Record<string, unknown>;
  for (const k of tokens) {
    if (!(k in rec)) out.push(`${label}: ${k} is missing`);
    else if (!isTokenValue(k, rec[k])) out.push(`${label}: ${k} is not a usable value`);
  }
  for (const k of Object.keys(rec)) if (!tokens.includes(k)) out.push(`${label}: ${k} is not a theme token`);
}

/** What is wrong with a value meant to be a theme; empty when it is one. */
export function themeProblems(x: unknown): string[] {
  if (!x || typeof x !== 'object') return ['a theme must be an object'];
  const d = x as Record<string, unknown>;
  const out: string[] = [];
  if (!isThemeName(d.name)) out.push(`name must be 1 to ${MAX_NAME} characters without control characters`);
  if (!THEME_KINDS.includes(d.kind as ThemeKind)) out.push('kind must be dark, light or hc');
  section(d.colors, 'colors', UI_TOKENS, out);
  section(d.syntax, 'syntax', MD_TOKENS, out);
  section(d.preview, 'preview', PROSE_TOKENS, out);
  return out;
}

export const isThemeDef = (x: unknown): x is ThemeDef => themeProblems(x).length === 0;

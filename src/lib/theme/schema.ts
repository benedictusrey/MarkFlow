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

/** A value that is safe to write into a rule: no way out of the declaration or the block, no url() or comment. */
export const isSafeValue = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[;{}<>\\@]|\/\*|url\(|expression\(/i.test(v);

function section(obj: unknown, label: string, tokens: readonly string[], out: string[]): void {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    out.push(`${label} must be an object`);
    return;
  }
  const rec = obj as Record<string, unknown>;
  for (const k of tokens) {
    if (!(k in rec)) out.push(`${label}: ${k} is missing`);
    else if (!isSafeValue(rec[k])) out.push(`${label}: ${k} is not a usable value`);
  }
  for (const k of Object.keys(rec)) if (!tokens.includes(k)) out.push(`${label}: ${k} is not a theme token`);
}

/** What is wrong with a value meant to be a theme; empty when it is one. */
export function themeProblems(x: unknown): string[] {
  if (!x || typeof x !== 'object') return ['a theme must be an object'];
  const d = x as Record<string, unknown>;
  const out: string[] = [];
  if (typeof d.name !== 'string' || !d.name.trim()) out.push('name must be a non-empty string');
  if (!THEME_KINDS.includes(d.kind as ThemeKind)) out.push('kind must be dark, light or hc');
  section(d.colors, 'colors', UI_TOKENS, out);
  section(d.syntax, 'syntax', MD_TOKENS, out);
  section(d.preview, 'preview', PROSE_TOKENS, out);
  return out;
}

export const isThemeDef = (x: unknown): x is ThemeDef => themeProblems(x).length === 0;

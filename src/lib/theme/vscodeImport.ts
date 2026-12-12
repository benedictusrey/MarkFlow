// Reading a VS Code colour theme into a MarkFlow theme. VS Code themes are JSONC (comments, trailing commas) and name
// hundreds of colours; MarkFlow keeps the few that mean something here and builds the rest with the factory, then
// fixes whatever the mix made unreadable. Only colours get through: anything else in the file is ignored.
import { t } from '../i18n/t';
import { over, parseColor, type Rgba } from './contrast';
import { generateTheme, fixTheme, type ThemeSeed } from './factory';
import { rgbToHex, rgbToOklch } from './oklch';
import { cleanName, isSafeValue, themeProblems, type ThemeDef } from './schema';

/** JSONC as JSON: comments become blanks (line breaks stay, so an error points at the right line), trailing commas go, strings are left alone. */
export function stripJsonc(text: string): string {
  const src = text.replace(/^\uFEFF/, '');
  let out = '';
  let i = 0;
  const n = src.length;
  // Pass one: comments.
  while (i < n) {
    const ch = src[i]!;
    if (ch === '"') {
      let j = i + 1;
      while (j < n && src[j] !== '"') j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (ch === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
    } else if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      out += src.slice(i, stop).replace(/[^\r\n]/g, ' ');
      i = stop;
    } else {
      out += ch;
      i++;
    }
  }
  // Pass two: a comma with only blanks between it and a closing bracket.
  let res = '';
  i = 0;
  const m = out.length;
  while (i < m) {
    const ch = out[i]!;
    if (ch === '"') {
      let j = i + 1;
      while (j < m && out[j] !== '"') j += out[j] === '\\' ? 2 : 1;
      res += out.slice(i, j + 1);
      i = j + 1;
    } else if (ch === ',') {
      let j = i + 1;
      while (j < m && /\s/.test(out[j]!)) j++;
      if (out[j] === '}' || out[j] === ']') res += ' ';
      else res += ch;
      i++;
    } else {
      res += ch;
      i++;
    }
  }
  return res;
}

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);

/** `#rrggbb`, or `#rrggbbaa` when the colour is translucent (kept as VS Code wrote it when it was 8-digit hex already). */
function hexWithAlpha(input: string, c: Rgba): string {
  const s = input.trim().toLowerCase();
  if (/^#[0-9a-f]{8}$/.test(s)) return s;
  const base = rgbToHex(c.r, c.g, c.b);
  return c.a < 1 ? `${base}${Math.round(c.a * 255).toString(16).padStart(2, '0')}` : base;
}

const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };

/** One colour from the file, or null; `under` is what a translucent colour is laid over when an opaque one is needed. */
function colour(v: unknown, under?: Rgba | null): string | null {
  if (typeof v !== 'string') return null;
  const c = parseColor(v);
  if (!c) return null;
  const solid = under && c.a < 1 ? over(c, under) : c;
  const hex = under ? rgbToHex(solid.r, solid.g, solid.b) : hexWithAlpha(v, c);
  return isSafeValue(hex) ? hex : null;
}

/** The foreground of the rule that names `scope`, VS Code style: a selector in a list matches, so does a longer name of the same scope; the most specific selector wins, then the last rule. */
function scopeColour(rules: unknown, scope: string): string | null {
  if (!Array.isArray(rules)) return null;
  let best: string | null = null;
  let bestLength = -1;
  for (const rule of rules) {
    if (!isObject(rule) || !isObject(rule.settings) || typeof rule.settings.foreground !== 'string') continue;
    const list = Array.isArray(rule.scope) ? rule.scope : typeof rule.scope === 'string' ? [rule.scope] : [];
    for (const entry of list) {
      if (typeof entry !== 'string') continue;
      for (const sel of entry.split(',').map((x) => x.trim())) {
        if ((sel === scope || sel.startsWith(`${scope}.`)) && sel.length >= bestLength) {
          best = rule.settings.foreground;
          bestLength = sel.length;
        }
      }
    }
  }
  return best;
}

/** True when `hex` could be a surface beside the editor background: close in lightness, little colour. */
function nearSurface(hex: string, paper: Rgba): boolean {
  const a = parseColor(hex);
  if (!a) return false;
  const x = rgbToOklch(a.r, a.g, a.b);
  const y = rgbToOklch(paper.r, paper.g, paper.b);
  return Math.abs(x.l - y.l) <= 0.12 && x.c <= 0.08;
}

/** A MarkFlow theme from the text (or the parsed object) of a VS Code colour theme. Throws when it is not one. */
export function importVsCodeTheme(input: string | unknown): ThemeDef {
  let root: unknown = input;
  if (typeof input === 'string') {
    try {
      root = JSON.parse(stripJsonc(input));
    } catch (e) {
      throw new Error(t('studio.vscodeNotJson'));
    }
  }
  if (!isObject(root)) throw new Error(t('studio.vscodeNotTheme'));
  // `include` (another theme file) is ignored: only this file's own colours count.
  const colors = isObject(root.colors) ? root.colors : {};
  const rules = root.tokenColors;
  const key = (k: string) => colour(colors[k]);

  const type = typeof root.type === 'string' ? root.type : '';
  const bgIn = parseColor(typeof colors['editor.background'] === 'string' ? (colors['editor.background'] as string) : '');
  const typed: 'dark' | 'light' | null = /light/i.test(type) ? 'light' : /dark|^hc$/i.test(type) ? 'dark' : null;
  let kind: 'dark' | 'light' = typed ?? 'dark';
  let paperRgb: Rgba | null = bgIn ? (bgIn.a < 1 ? over(bgIn, typed === 'light' ? WHITE : BLACK) : bgIn) : null;
  if (!typed && paperRgb) kind = 0.2126 * (paperRgb.r / 255) + 0.7152 * (paperRgb.g / 255) + 0.0722 * (paperRgb.b / 255) > 0.5 ? 'light' : 'dark';
  const paper = paperRgb ? rgbToHex(paperRgb.r, paperRgb.g, paperRgb.b) : undefined;
  const flat = (v: unknown) => colour(v, paperRgb ?? (kind === 'light' ? WHITE : BLACK));

  const fg = flat(colors['editor.foreground']) ?? undefined;
  const link = flat(colors['textLink.foreground']) ?? flat(colors['textLink.activeForeground']);
  const accent = flat(colors['focusBorder']) ?? link ?? flat(colors['button.background']) ?? '';
  const name = cleanName(typeof root.name === 'string' ? root.name : '') || t('studio.importedName');

  const seed: ThemeSeed = { kind, accent, paper, ink: fg, name };
  const base = generateTheme(seed);
  const next: ThemeDef = { ...base, name, colors: { ...base.colors }, syntax: { ...base.syntax }, preview: { ...base.preview } };
  const paperAt = parseColor(next.colors['--bg-editor'])!;

  // The side bar and the status bar are only taken when they are quiet surfaces beside the editor: a bright status bar is a brand stripe, not chrome.
  const surface = (v: unknown) => {
    const c = flat(v);
    return c && nearSurface(c, paperAt) ? c : null;
  };
  const panel = surface(colors['sideBar.background']);
  if (panel) {
    next.colors['--bg-panel'] = panel;
    next.syntax['--md-code-bg'] = panel;
    next.preview['--prose-code-bg'] = panel;
  }
  const chrome = surface(colors['statusBar.background']) ?? surface(colors['titleBar.activeBackground']) ?? surface(colors['activityBar.background']);
  if (chrome) next.colors['--bg-chrome'] = chrome;
  const muted = flat(colors['descriptionForeground']) ?? flat(colors['sideBar.foreground']) ?? flat(colors['statusBar.foreground']);
  if (muted) {
    next.colors['--text-muted'] = muted;
    next.syntax['--md-mark'] = muted;
    next.syntax['--syntax-punctuation'] = muted;
  }
  const rule = key('editorGroup.border') ?? key('sideBar.border') ?? key('panel.border');
  if (rule) {
    next.colors['--border-subtle'] = rule;
    next.syntax['--md-quote-bar'] = rule;
    next.preview['--prose-quote-bar'] = rule;
    next.preview['--prose-table-rule'] = rule;
  }
  const selection = key('editor.selectionBackground');
  if (selection) next.colors['--selection'] = selection;

  const tok = (scope: string) => flat(scopeColour(rules, scope));
  const linkColour = link ?? tok('markup.underline.link');
  if (linkColour) {
    next.syntax['--md-link'] = linkColour;
    next.preview['--prose-link'] = linkColour;
  }
  const heading = tok('markup.heading');
  if (heading) next.syntax['--md-heading'] = heading;
  const marks = tok('markup.bold') ?? tok('markup.italic');
  if (marks) next.syntax['--md-mark'] = marks;
  const raw = tok('markup.inline.raw');
  if (raw) next.syntax['--syntax-string'] = raw;
  const quote = tok('markup.quote');
  if (quote) {
    next.syntax['--md-quote-bar'] = quote;
    next.preview['--prose-quote-bar'] = quote;
  }

  const fixed = fixTheme(next);
  if (fixed.failed.length) throw new Error(t('studio.unreadable'));
  const out = fixed.theme;
  const problems = themeProblems(out);
  if (problems.length) throw new Error(problems.join('; '));
  return out;
}

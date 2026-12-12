import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastChecks } from './contrast';
import { hexToOklch } from './oklch';
import { isSafeValue, themeProblems } from './schema';
import { importVsCodeTheme, stripJsonc } from './vscodeImport';

const sample = readFileSync(join(__dirname, 'fixtures', 'sample-vscode-theme.jsonc'), 'utf8');
const failures = (text: string) =>
  contrastChecks(importVsCodeTheme(text))
    .filter((c) => !c.ok)
    .map((c) => `${c.fg} on ${c.bg}: ${c.ratio.toFixed(2)} < ${c.min}`);

describe('stripJsonc', () => {
  it('removes line and block comments and trailing commas', () => {
    const out = stripJsonc('{ // a\n "a": 1, /* b */ "b": [1, 2,], }');
    expect(JSON.parse(out)).toEqual({ a: 1, b: [1, 2] });
  });
  it('leaves comment-like text and commas inside strings alone', () => {
    const text = '{"a": "// not a comment", "b": "/* nor this */", "c": "x,]", "d": "say \\"//\\" now",}';
    expect(JSON.parse(stripJsonc(text))).toEqual({ a: '// not a comment', b: '/* nor this */', c: 'x,]', d: 'say "//" now' });
  });
  it('keeps the line breaks, so an error still points at the right line', () => {
    expect(stripJsonc('{\n// one\n/* two\nthree */\n"a": 1}').split('\n')).toHaveLength(5);
  });
  it('drops a byte order mark', () => {
    expect(JSON.parse(stripJsonc('\uFEFF{"a":1}'))).toEqual({ a: 1 });
  });
});

describe('importVsCodeTheme', () => {
  const t = importVsCodeTheme(sample);
  it('reads the sample (JSONC, include ignored) into a complete, safe theme', () => {
    expect(themeProblems(t)).toEqual([]);
    expect(t.name).toBe('Sample Night');
    expect(t.kind).toBe('dark');
  });
  it('sets the editor background and the text colour from the workbench colours', () => {
    expect(t.colors['--bg-editor']).toBe('#1e2233');
    expect(t.colors['--text-primary']).toBe('#d4d9ec');
  });
  it('sets the heading colour from markup.heading (a scope list), and the link from the link scopes', () => {
    expect(t.syntax['--md-heading']).toBe('#ffb86c');
    expect(t.syntax['--md-link']).toBe('#6cb6ff');
    expect(t.preview['--prose-link']).toBe('#6cb6ff');
  });
  it('maps focusBorder to the accent', () => {
    expect(t.colors['--accent']).toBe('#e5a000');
  });
  it('maps the sidebar and the status bar to the panel and the chrome', () => {
    expect(t.colors['--bg-panel']).toBe('#1a1e2e');
    expect(t.colors['--bg-chrome']).toBe('#171a28');
    expect(t.syntax['--md-code-bg']).toBe('#1a1e2e');
  });
  it('maps the markdown scopes: comma lists, prefixes, bold and italic to the marks, raw to strings, quote to the bar', () => {
    expect(t.syntax['--syntax-string']).toBe('#50fa7b');
    expect(t.syntax['--md-quote-bar']).toBe('#6272a4');
    expect(t.preview['--prose-quote-bar']).toBe('#6272a4');
    // The bold colour is the marks' colour; the fixer may nudge its lightness, never its hue.
    expect(Math.abs(hexToOklch(t.syntax['--md-mark'])!.h - hexToOklch('#ff79c6')!.h)).toBeLessThan(6);
  });
  it('keeps the alpha VS Code gives as 8-digit hex', () => {
    expect(t.colors['--selection']).toBe('#4a5a9a80');
    expect(t.colors['--border-subtle']).toBe('#ffffff1a');
  });
  it('derives every other token, and what it derives passes every contrast pair', () => {
    expect(failures(sample)).toEqual([]);
    expect(Object.keys(t.syntax).length).toBeGreaterThan(10);
  });
  it('writes only safe values (a url() in the file never gets through)', () => {
    for (const group of [t.colors, t.syntax, t.preview]) for (const v of Object.values(group)) expect(isSafeValue(v), v).toBe(true);
    expect(JSON.stringify(t)).not.toContain('javascript');
  });
  it('adjusts a mapped colour that is too dim for the theme', () => {
    const dim = JSON.stringify({ type: 'dark', colors: { 'editor.background': '#101010', 'editor.foreground': '#202020' }, tokenColors: [{ scope: 'markup.heading', settings: { foreground: '#181818' } }] });
    expect(failures(dim)).toEqual([]);
    expect(importVsCodeTheme(dim).syntax['--md-heading']).not.toBe('#181818');
  });
  it('takes a light theme from `type`, or from the editor background when there is none', () => {
    expect(importVsCodeTheme('{"type":"light","colors":{}}').kind).toBe('light');
    expect(importVsCodeTheme('{"colors":{"editor.background":"#fafafa"}}').kind).toBe('light');
    expect(importVsCodeTheme('{"colors":{"editor.background":"#101010"}}').kind).toBe('dark');
    expect(importVsCodeTheme('{"type":"hcLight","colors":{}}').kind).toBe('light');
    expect(importVsCodeTheme('{"type":"hc","colors":{}}').kind).toBe('dark');
  });
  it('flattens a translucent editor background and text onto something opaque', () => {
    const d = importVsCodeTheme('{"type":"dark","colors":{"editor.background":"#10101080","editor.foreground":"#ffffffcc"}}');
    expect(d.colors['--bg-editor']).toMatch(/^#[0-9a-f]{6}$/);
    expect(d.colors['--text-primary']).toMatch(/^#[0-9a-f]{6}$/);
    expect(failures('{"type":"dark","colors":{"editor.background":"#10101080","editor.foreground":"#ffffffcc"}}')).toEqual([]);
  });
  it('ignores a status bar or sidebar that is far from the editor (a bright blue bar is not a chrome)', () => {
    const d = importVsCodeTheme('{"type":"dark","colors":{"editor.background":"#1e1e1e","statusBar.background":"#007acc","sideBar.background":"#ff0000"}}');
    expect(d.colors['--bg-chrome']).not.toBe('#007acc');
    expect(d.colors['--bg-panel']).not.toBe('#ff0000');
    expect(failures('{"type":"dark","colors":{"editor.background":"#1e1e1e","statusBar.background":"#007acc"}}')).toEqual([]);
  });
  it('gives a theme with nothing mapped a name and a full set of tokens', () => {
    const d = importVsCodeTheme('{}');
    expect(themeProblems(d)).toEqual([]);
    expect(d.name.length).toBeGreaterThan(0);
  });
  it('refuses what is not JSON, or not an object', () => {
    expect(() => importVsCodeTheme('not json')).toThrow();
    expect(() => importVsCodeTheme('[1,2]')).toThrow();
    expect(() => importVsCodeTheme('')).toThrow();
  });
  it('takes an already parsed object too', () => {
    expect(importVsCodeTheme({ name: 'Obj', type: 'light', colors: { 'editor.background': '#ffffff' } }).name).toBe('Obj');
  });
  it('matches scopes the way VS Code names them: any selector in a list, a longer name of the same scope, the most specific selector wins', () => {
    const d = importVsCodeTheme({ type: 'dark', colors: { 'editor.background': '#111111' }, tokenColors: [
      { scope: 'markup.heading', settings: { foreground: '#ff0000' } },
      { scope: ['x.y', 'markup.heading.markdown'], settings: { foreground: '#ffaa00' } },
    ] });
    expect(d.syntax['--md-heading']).toBe('#ffaa00');
  });
});

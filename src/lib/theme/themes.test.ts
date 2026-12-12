import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyTheme, themeCss } from './apply';
import { BUILTIN_THEMES, builtinTheme } from './builtin';
import { effectiveThemeId, pickThemePatch } from './select';
import { MD_TOKENS, PROSE_TOKENS, themeProblems, UI_TOKENS, type ThemeDef } from './schema';

const root = join(__dirname, '..', '..', '..');
const css = readFileSync(join(root, 'src', 'styles', 'tokens.css'), 'utf8');

describe('the eight built-in themes', () => {
  it('are Dusk, Dawn, Linen, Graphite, Tidewater, Fjord and the two high contrast themes', () => {
    expect(BUILTIN_THEMES.map((t) => t.id)).toEqual(['dusk', 'dawn', 'linen', 'graphite', 'tidewater', 'fjord', 'hc-dark', 'hc-light']);
    expect(BUILTIN_THEMES.map((t) => t.def.kind)).toEqual(['dark', 'light', 'light', 'dark', 'dark', 'light', 'hc', 'hc']);
  });
  it.each(BUILTIN_THEMES.map((t) => [t.id, t.def] as const))('%s defines every token and nothing else', (_id, def) => {
    expect(themeProblems(def)).toEqual([]);
    expect(Object.keys(def.colors).sort()).toEqual([...UI_TOKENS].sort());
    expect(Object.keys(def.syntax).sort()).toEqual([...MD_TOKENS].sort());
    expect(Object.keys(def.preview).sort()).toEqual([...PROSE_TOKENS].sort());
  });
  it('seed colours follow A13 for Dusk and Dawn', () => {
    const dusk = builtinTheme('dusk')!.colors;
    const dawn = builtinTheme('dawn')!.colors;
    expect([dusk['--bg-editor'], dusk['--accent'], dusk['--brand-violet']]).toEqual(['#121826', '#6d8bff', '#9b6bde']);
    expect([dawn['--bg-editor'], dawn['--accent'], dawn['--signal-amber']]).toEqual(['#ffffff', '#3a5bd9', '#9a6400']);
  });
});

describe('schema', () => {
  it('names tokens as the custom properties themselves', () => {
    for (const k of [...UI_TOKENS, ...MD_TOKENS, ...PROSE_TOKENS]) expect(k).toMatch(/^--[a-z0-9-]+$/);
  });
  it('reports what is missing or wrong', () => {
    expect(themeProblems(null).length).toBeGreaterThan(0);
    const dusk = builtinTheme('dusk')!;
    const { ['--accent']: _a, ...colors } = dusk.colors;
    expect(themeProblems({ ...dusk, colors }).join()).toContain('--accent');
    expect(themeProblems({ ...dusk, kind: 'sepia' }).join()).toContain('kind');
    expect(themeProblems({ ...dusk, colors: { ...dusk.colors, '--accent': 'red; } body { display: none' } }).join()).toContain('--accent');
  });
});

describe('tokens.css', () => {
  const block = (selector: string) => {
    const at = css.indexOf(selector);
    return at < 0 ? '' : css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  };
  const props = (body: string) => Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim().replace(/\s+/g, ' ')]));

  it('keeps Dusk as the :root fallback, matching the Dusk JSON exactly', () => {
    const fallback = props(block(':root {'));
    const dusk = builtinTheme('dusk')!;
    const all = { ...dusk.colors, ...dusk.syntax, ...dusk.preview };
    for (const [k, v] of Object.entries(all)) expect(fallback[k], k).toBe(v);
    expect(fallback['color-scheme'] ?? css).toBeTruthy();
    expect(block(':root {')).toContain('color-scheme: dark');
  });
  it('has no other theme block: Dawn lives in its JSON only', () => {
    expect(css).not.toMatch(/data-theme/);
    expect(css).not.toMatch(/#ffffff|#f3f5f9/i);
  });
});

describe('applyTheme', () => {
  afterEach(() => {
    document.getElementById('mf-theme')?.remove();
    document.documentElement.removeAttribute('data-theme-kind');
  });
  const dawn = builtinTheme('dawn')!;

  it('writes one <style id="mf-theme"> of :root custom properties, and replaces it next time', () => {
    applyTheme(dawn);
    applyTheme(builtinTheme('graphite')!);
    const styles = document.querySelectorAll('style#mf-theme');
    expect(styles).toHaveLength(1);
    const text = styles[0]!.textContent!;
    expect(text.startsWith(':root{')).toBe(true);
    expect(text).toContain('--bg-editor:' + builtinTheme('graphite')!.colors['--bg-editor']);
    expect(text).not.toContain(dawn.colors['--bg-chrome']);
  });
  it('sets data-theme-kind and color-scheme, from the kind (and the background for high contrast)', () => {
    applyTheme(dawn);
    expect(document.documentElement.dataset.themeKind).toBe('light');
    expect(themeCss(dawn)).toContain('color-scheme:light');
    applyTheme(builtinTheme('hc-dark')!);
    expect(document.documentElement.dataset.themeKind).toBe('hc');
    expect(themeCss(builtinTheme('hc-dark')!)).toContain('color-scheme:dark');
    expect(themeCss(builtinTheme('hc-light')!)).toContain('color-scheme:light');
  });
  it('refuses a value that could break out of the rule', () => {
    const bad = { ...dawn, colors: { ...dawn.colors, '--accent': 'red;}body{display:none' } } as ThemeDef;
    expect(() => themeCss(bad)).toThrow();
  });
  it('is the style that wins: it comes after the bundled sheets', () => {
    const late = document.createElement('style');
    document.head.append(late);
    applyTheme(dawn);
    expect(document.head.lastElementChild?.id).toBe('mf-theme');
    late.remove();
  });
});

describe('which theme is showing', () => {
  const base = { id: 'dusk', followSystem: true, dark: 'graphite', light: 'linen' };
  it('is the chosen theme when not following the system', () => {
    expect(effectiveThemeId({ ...base, followSystem: false, id: 'fjord' }, true)).toBe('fjord');
  });
  it('is the dark or light slot by the system setting when following it', () => {
    expect(effectiveThemeId(base, true)).toBe('graphite');
    expect(effectiveThemeId(base, false)).toBe('linen');
  });
  it('falls back to Dusk and Dawn for an unknown theme', () => {
    expect(effectiveThemeId({ ...base, followSystem: false, id: 'gone' }, false)).toBe('dusk');
    expect(effectiveThemeId({ ...base, dark: 'gone', light: 'gone' }, true)).toBe('dusk');
    expect(effectiveThemeId({ ...base, dark: 'gone', light: 'gone' }, false)).toBe('dawn');
  });
});

describe('picking a theme', () => {
  const on = { id: 'dusk', followSystem: true, dark: 'dusk', light: 'dawn' };
  it('sets the id, and the slot of its kind while following the system', () => {
    expect(pickThemePatch('tidewater', on)).toEqual({ theme: { id: 'tidewater', dark: 'tidewater' } });
    expect(pickThemePatch('linen', on)).toEqual({ theme: { id: 'linen', light: 'linen' } });
  });
  it('sets only the id when not following the system', () => {
    expect(pickThemePatch('linen', { ...on, followSystem: false })).toEqual({ theme: { id: 'linen' } });
  });
  it('turns following off for a high contrast theme', () => {
    expect(pickThemePatch('hc-dark', on)).toEqual({ theme: { id: 'hc-dark', followSystem: false } });
  });
  it('ignores a theme that does not exist', () => {
    expect(pickThemePatch('nope', on)).toBeNull();
  });
});

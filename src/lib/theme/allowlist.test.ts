import { describe, expect, it } from 'vitest';
import { BUILTIN_THEMES } from './builtin';
import { generateTheme } from './factory';
import { isColour, isShadow, isThemeName, isTokenValue, MAX_NAME, themeProblems } from './schema';

describe('theme value allowlist (same rule as the backend)', () => {
  it('takes plain colours', () => {
    for (const g of ['#abc', '#abcd', '#6d8bff', '#6d8bff80', 'transparent', 'rgb(109 139 255 / 0.25)', 'rgba(0, 0, 0, 0.5)', 'hsl(210 50% 40%)', 'hsla(210deg, 50%, 40%, .5)']) {
      expect(isTokenValue('--accent', g), g).toBe(true);
      expect(isTokenValue('--selection', g), g).toBe(true);
    }
  });

  it('refuses everything else as a colour', () => {
    for (const b of [
      'red', 'url(x)', 'URL( x )', 'image-set("a.png" 1x)', 'cross-fade(#fff, #000)', 'var(--x)', 'rgb(0 0 0', 'rgb(0 0 0))', '#12', '#12345', '#ggg', 'rgb(var(--a) 0 0)',
      'rgb(1 2 "3")', 'rgb(0, 0)', 'linear-gradient(#000, #fff)', ' #fff', '#fff ', '', 'red; }', 'a{b}', '@import', 'x/*y*/', 'expression(1)', '0 1px 2px #000',
    ]) {
      expect(isTokenValue('--accent', b), b).toBe(false);
    }
    expect(isTokenValue('--accent', 5)).toBe(false);
    expect(isTokenValue('--accent', `#${'a'.repeat(201)}`)).toBe(false);
  });

  it('takes shadows with a grammar and only on the shadow tokens', () => {
    for (const g of ['0 8px 24px rgb(0 0 0 / 0.28)', '0 1px 2px rgb(0 0 0 / 0.32), 0 0 0 1px rgb(255 255 255 / 0.03)', 'inset 0 1px #fff', '0 0 0 1px #000 inset', 'none']) {
      expect(isTokenValue('--shadow-popover', g), g).toBe(true);
    }
    for (const b of ['0 8px 24px', '0 8px 24px url(x)', '0 8px 24px image-set("a" 1x)', '0 8px 24px var(--x)', '0 8px 24px rgb(0 0 0', '0 8px 24px red', '0 8px 24px #000 #fff', '8px #000', '0 8px 24px #000; }', 'inset inset 0 1px #fff']) {
      expect(isShadow(b), b).toBe(false);
    }
    expect(isTokenValue('--accent', '0 1px 2px #000')).toBe(false);
    expect(isTokenValue('--shadow-raised', '#000')).toBe(false);
    expect(isColour('url(x)')).toBe(false);
  });

  it('keeps names short and plain', () => {
    expect(isThemeName('n'.repeat(MAX_NAME))).toBe(true);
    for (const b of ['n'.repeat(MAX_NAME + 1), '', '  ', 'a\nb', 'a\u0007b', 'a\u0085b', 'a\u200bb', 'a\u200fb', 'a\u202eb', 'a\u2066b', 'a\u2069b', 'a\ufeffb', '\ufeff']) expect(isThemeName(b), JSON.stringify(b)).toBe(false);
  });

  it('refuses hidden characters in values', () => {
    for (const c of ['\u200b', '\u202e', '\u2066', '\ufeff']) expect(isTokenValue('--accent', `#fff${c}`)).toBe(false);
  });

  it('is met by every built-in and everything the generator makes', () => {
    for (const t of BUILTIN_THEMES) expect(themeProblems(t.def), t.id).toEqual([]);
    for (const kind of ['dark', 'light'] as const) for (let h = 0; h < 360; h += 30) expect(themeProblems(generateTheme({ name: 'x', kind, accent: `#${(h * 7919 % 0xffffff).toString(16).padStart(6, '0')}` })), `${kind} ${h}`).toEqual([]);
  });
});

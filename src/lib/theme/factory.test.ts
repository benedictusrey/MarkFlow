import { describe, expect, it } from 'vitest';
import { contrastChecks } from './contrast';
import { BUILTIN_THEMES } from './builtin';
import { fixTheme, generateTheme, generateWithReport, type ThemeSeed } from './factory';
import { hexToOklch, oklchToHex } from './oklch';
import { isThemeDef, themeProblems } from './schema';
import { themeCss } from './apply';

const HUES = Array.from({ length: 12 }, (_, i) => i * 30);
const accentAt = (h: number, l = 0.65, c = 0.16) => oklchHex(l, c, h);
function oklchHex(l: number, c: number, h: number) {
  return oklchToHex(l, c, h);
}

/** Every pair that misses, and every pair the generator itself reports as not fixed (it must report none). */
const failures = (seed: ThemeSeed) => {
  const out = generateWithReport(seed);
  return [...contrastChecks(out.theme).filter((c) => !c.ok).map((c) => `${c.fg} on ${c.bg}: ${c.ratio.toFixed(2)} < ${c.min}`), ...out.failed.map((f) => `reported ${f}`)];
};

describe('generateTheme: every accent hue passes every contrast pair the built-ins pass', () => {
  for (const kind of ['dark', 'light'] as const) {
    for (const withPaperAndInk of [false, true]) {
      it.each(HUES)(`${kind}, ${withPaperAndInk ? 'with paper and ink' : 'plain'}, hue %i`, (h) => {
        const seed: ThemeSeed = { kind, accent: accentAt(h), name: 'Sweep' };
        if (withPaperAndInk) {
          seed.paper = kind === 'dark' ? oklchHex(0.22, 0.03, (h + 40) % 360) : oklchHex(0.97, 0.02, (h + 40) % 360);
          seed.ink = kind === 'dark' ? oklchHex(0.88, 0.03, h) : oklchHex(0.28, 0.04, h);
        }
        expect(failures(seed)).toEqual([]);
      });
    }
  }
});

describe('generateTheme: random seeds', () => {
  // A small seeded generator, so a failure names a seed that can be run again.
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const hex = (r: () => number) => `#${Math.floor(r() * 0x1000000).toString(16).padStart(6, '0')}`;
  it('passes every pair for 500 seeds, with random accent, paper and ink, any of them missing', { timeout: 120_000 }, () => {
    const r = rng(2205);
    for (let i = 0; i < 500; i++) {
      const seed: ThemeSeed = { kind: r() < 0.5 ? 'dark' : 'light', accent: hex(r), name: `r${i}` };
      if (r() < 0.5) seed.paper = hex(r);
      if (r() < 0.5) seed.ink = hex(r);
      expect(failures(seed), JSON.stringify(seed)).toEqual([]);
    }
  });
});

describe('fixTheme: the final check', () => {
  const base = generateTheme({ kind: 'dark', accent: '#6d8bff', name: 'x' });
  it('reports no failure for a theme it made readable', () => {
    expect(fixTheme(base).failed).toEqual([]);
  });
  it('says so, rather than ship a broken theme, when no text colour can be read on the paper', () => {
    const hcGrey = { ...base, kind: 'hc' as const, colors: { ...base.colors, '--bg-editor': '#777777' } };
    const out = fixTheme(hcGrey);
    expect(out.failed.length).toBeGreaterThan(0);
    expect(contrastChecks(out.theme).some((c) => !c.ok)).toBe(true);
  });
  it('built-in themes, high contrast ones included, come through unchanged with nothing failing', () => {
    for (const b of BUILTIN_THEMES) {
      const out = fixTheme(b.def);
      expect(out.failed, b.id).toEqual([]);
      expect(out.theme, b.id).toEqual(b.def);
      expect(out.adjusted, b.id).toEqual([]);
    }
  });
  it('a passing theme made opaque on the selection always ends with nothing failing (200 seeds)', { timeout: 120_000 }, () => {
    let seed = 99;
    const r = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const hex = () => `#${Math.floor(r() * 0x1000000).toString(16).padStart(6, '0')}`;
    for (let i = 0; i < 200; i++) {
      const g = generateTheme({ kind: r() < 0.5 ? 'dark' : 'light', accent: hex(), paper: r() < 0.5 ? hex() : undefined, name: `r${i}` });
      const out = fixTheme({ ...g, colors: { ...g.colors, '--selection': hex() } });
      expect(out.failed, g.colors['--bg-editor']).toEqual([]);
      expect(contrastChecks(out.theme).filter((c) => !c.ok)).toEqual([]);
    }
  });
  // A weak check, only that the report is honest: dark and light themes relabelled as high contrast may be unfixable,
  // and then `failed` says so; it is empty exactly when every pair passes.
  it('weak check: for dark and light themes relabelled hc, failed is empty exactly when every pair passes (200 seeds)', { timeout: 180_000 }, () => {
    let seed = 7;
    const r = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const hex = () => `#${Math.floor(r() * 0x1000000).toString(16).padStart(6, '0')}`;
    for (let i = 0; i < 200; i++) {
      const g = generateTheme({ kind: r() < 0.5 ? 'dark' : 'light', accent: hex(), paper: r() < 0.5 ? hex() : undefined, name: `r${i}` });
      const out = fixTheme({ ...g, kind: 'hc' });
      expect(out.failed.length === 0).toBe(contrastChecks(out.theme).every((c) => c.ok));
    }
  });
});

describe('generateTheme: adversarial seeds', () => {
  const seeds: Array<[string, ThemeSeed]> = [
    ['a near-white accent on light', { kind: 'light', accent: '#fafaff', name: 'x' }],
    ['a near-black accent on dark', { kind: 'dark', accent: '#05050a', name: 'x' }],
    ['a pure yellow accent on light', { kind: 'light', accent: '#ffff00', name: 'x' }],
    ['a pure blue accent on dark', { kind: 'dark', accent: '#0000ff', name: 'x' }],
    ['a grey accent', { kind: 'dark', accent: '#808080', name: 'x' }],
    ['paper close to ink (light)', { kind: 'light', accent: '#3a5bd9', paper: '#f0f0f0', ink: '#eeeeee', name: 'x' }],
    ['paper equal to ink (dark)', { kind: 'dark', accent: '#6d8bff', paper: '#222222', ink: '#222222', name: 'x' }],
    ['a dark paper on a light seed', { kind: 'light', accent: '#3a5bd9', paper: '#101010', name: 'x' }],
    ['a white paper on a dark seed', { kind: 'dark', accent: '#6d8bff', paper: '#ffffff', name: 'x' }],
    ['a mid grey paper', { kind: 'dark', accent: '#6d8bff', paper: '#808080', name: 'x' }],
    ['a saturated paper and ink', { kind: 'light', accent: '#ff00ff', paper: '#ffff00', ink: '#00ffff', name: 'x' }],
    ['accent equal to paper', { kind: 'light', accent: '#ffffff', paper: '#ffffff', name: 'x' }],
  ];
  it.each(seeds)('%s', (_label, seed) => {
    expect(failures(seed)).toEqual([]);
  });
});

describe('generateTheme: the shape', () => {
  const dark = generateTheme({ kind: 'dark', accent: '#6d8bff', name: 'Mine' });
  const light = generateTheme({ kind: 'light', accent: '#3a5bd9', name: 'Mine' });
  it('is a complete theme made of values that are safe to write', () => {
    expect(themeProblems(dark)).toEqual([]);
    expect(isThemeDef(light)).toBe(true);
    expect(() => themeCss(dark)).not.toThrow();
    expect(() => themeCss(light)).not.toThrow();
  });
  it('carries the name and the kind', () => {
    expect([dark.name, dark.kind, light.kind]).toEqual(['Mine', 'dark', 'light']);
  });
  it('uses the accent as given when it already works', () => {
    expect(dark.colors['--accent']).toBe('#6d8bff');
  });
  it('makes dark surfaces dark and light surfaces light, text the other way', () => {
    expect(hexToOklch(dark.colors['--bg-editor'])!.l).toBeLessThan(0.3);
    expect(hexToOklch(dark.colors['--text-primary'])!.l).toBeGreaterThan(0.8);
    expect(hexToOklch(light.colors['--bg-editor'])!.l).toBeGreaterThan(0.9);
    expect(hexToOklch(light.colors['--text-primary'])!.l).toBeLessThan(0.35);
  });
  it('tints the surfaces from the accent hue', () => {
    const h = hexToOklch(dark.colors['--bg-editor'])!.h;
    const a = hexToOklch('#6d8bff')!.h;
    expect(Math.abs(h - a)).toBeLessThan(15);
  });
  it('keeps the signal colours on their meaning: coral near 30, teal near 185, amber near 75, within 25 degrees', () => {
    const anchors = { coral: 30, teal: 185, amber: 75 } as const;
    const off = (h: number, to: number) => Math.abs((((h - to) % 360) + 540) % 360 - 180);
    for (const kind of ['dark', 'light'] as const) {
      for (let step = 0; step < 12; step++) {
        const accentHue = step * 30;
        const d = generateTheme({ kind, accent: oklchHex(kind === 'dark' ? 0.72 : 0.5, 0.14, accentHue), name: 'x' });
        for (const [name, anchor] of Object.entries(anchors)) {
          const colour = d.colors[`--signal-${name}` as '--signal-coral'];
          const o = off(hexToOklch(colour)!.h, anchor);
          expect(o, `${kind} accent ${accentHue} ${name}`).toBeLessThanOrEqual(26);
        }
        // The close button and the invalid colour follow coral, strings follow teal, numbers amber.
        expect(off(hexToOklch(d.colors['--close-hover-bg'])!.h, anchors.coral), `${kind} ${accentHue} close`).toBeLessThanOrEqual(26);
        expect(off(hexToOklch(d.syntax['--syntax-invalid'])!.h, anchors.coral), `${kind} ${accentHue} invalid`).toBeLessThanOrEqual(26);
      }
    }
  });
  it('leaves coral red-orange for a red accent, and still moves a little with the accent', () => {
    const red = generateTheme({ kind: 'dark', accent: oklchHex(0.65, 0.2, 25), name: 'red' });
    const h = hexToOklch(red.colors['--signal-coral'])!.h;
    expect(h).toBeGreaterThan(15);
    expect(h).toBeLessThan(55);
    const a = hexToOklch(generateTheme({ kind: 'dark', accent: oklchHex(0.7, 0.14, 0), name: 'a' }).colors['--signal-coral'])!.h;
    const b = hexToOklch(generateTheme({ kind: 'dark', accent: oklchHex(0.7, 0.14, 60), name: 'b' }).colors['--signal-coral'])!.h;
    expect(b).toBeGreaterThan(a);
  });
  it('keeps the code background apart from the editor background', () => {
    expect(dark.syntax['--md-code-bg']).not.toBe(dark.colors['--bg-editor']);
    expect(light.preview['--prose-code-bg']).not.toBe(light.colors['--bg-editor']);
  });
  it('takes paper as the editor background and ink as the text', () => {
    const t = generateTheme({ kind: 'light', accent: '#3a5bd9', paper: '#f4ecd8', ink: '#2b2118', name: 'Paper' });
    expect(t.colors['--bg-editor']).toBe('#f4ecd8');
    expect(t.colors['--text-primary']).toBe('#2b2118');
  });
  it('is deterministic', () => {
    expect(generateTheme({ kind: 'dark', accent: '#6d8bff', name: 'Mine' })).toEqual(dark);
  });
  it('does not fail on text that is not a colour', () => {
    expect(isThemeDef(generateTheme({ kind: 'dark', accent: 'banana', name: 'Fallback' }))).toBe(true);
    expect(failures({ kind: 'dark', accent: 'banana', paper: 'nope', ink: 'nope', name: 'Fallback' })).toEqual([]);
  });
  it('gives an empty name a name', () => {
    expect(generateTheme({ kind: 'dark', accent: '#6d8bff', name: '   ' }).name.length).toBeGreaterThan(0);
  });
});

describe('generateWithReport', () => {
  it('names the tokens it had to adjust, none for a seed that needed nothing', () => {
    const easy = generateWithReport({ kind: 'dark', accent: '#6d8bff', name: 'a' });
    expect(easy.theme.colors['--accent']).toBe('#6d8bff');
    const hard = generateWithReport({ kind: 'light', accent: '#ffff00', name: 'b' });
    expect(hard.adjusted).toContain('accent');
    expect(hard.theme.colors['--accent']).not.toBe('#ffff00');
    expect(Math.abs(hexToOklch(hard.theme.colors['--accent'])!.h - hexToOklch('#ffff00')!.h)).toBeLessThan(12);
  });
  it('reports a user ink that was too close to the paper', () => {
    const r = generateWithReport({ kind: 'light', accent: '#3a5bd9', paper: '#f0f0f0', ink: '#eeeeee', name: 'x' });
    expect(r.adjusted).toContain('text-primary');
  });
});

import { describe, expect, it } from 'vitest';
import { BUILTIN_THEMES } from './builtin';
import { contrastChecks, contrastRatio, parseColor, themeContrast } from './contrast';

describe('contrastRatio (WCAG relative luminance)', () => {
  it('is 21 for black on white and 1 for a colour on itself', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#6d8bff', '#6d8bff')).toBeCloseTo(1, 5);
  });
  it('matches published values', () => {
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });
  it('reads short hex, rgb() and rgba() forms', () => {
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('rgb(4 8 16 / 0.5)')).toEqual({ r: 4, g: 8, b: 16, a: 0.5 });
    expect(parseColor('rgba(4, 8, 16, 0.25)')).toEqual({ r: 4, g: 8, b: 16, a: 0.25 });
    expect(parseColor('#11223380')?.a).toBeCloseTo(0.5, 2);
    expect(parseColor('not a colour')).toBeNull();
  });
});

describe('every built-in theme passes AA', () => {
  it.each(BUILTIN_THEMES.map((t) => [t.id, t.def] as const))('%s', (_id, def) => {
    const failures = themeContrast(def).filter((c) => !c.ok).map((c) => `${c.fg} on ${c.bg}: ${c.ratio.toFixed(2)} < ${c.min}`);
    expect(failures).toEqual([]);
  });
  it('checks text at 4.5 and UI at 3 at least, and high contrast harder', () => {
    for (const { def } of BUILTIN_THEMES) {
      const checks = contrastChecks(def);
      expect(checks.some((c) => c.fg === 'text-primary' && c.bg === 'bg-editor' && c.min >= 4.5)).toBe(true);
      expect(checks.some((c) => c.fg === 'accent' && c.bg === 'bg-editor' && c.min >= 3)).toBe(true);
      if (def.kind === 'hc') expect(checks.find((c) => c.fg === 'text-primary' && c.bg === 'bg-editor')!.min).toBeGreaterThanOrEqual(7);
      if (def.kind === 'hc') expect(checks.some((c) => c.fg === 'border-subtle' && c.min >= 3)).toBe(true);
    }
  });
  it('also checks the pairs R117 and R120 added', () => {
    for (const { id, def } of BUILTIN_THEMES) {
      const checks = contrastChecks(def);
      const has = (fg: string, bg: string, min: number) => expect(checks.some((c) => c.fg === fg && c.bg === bg && c.min >= min), `${id}: ${fg} on ${bg} at ${min}`).toBe(true);
      const text = def.kind === 'hc' ? 7 : 4.5;
      const ui = def.kind === 'hc' ? 4.5 : 3;
      for (const bg of ['bg-editor', 'bg-chrome', 'bg-panel', 'bg-elevated']) {
        has('border-control', bg, ui);
        for (const ink of ['signal-teal-ink', 'signal-coral-ink', 'signal-amber-ink', 'brand-violet-ink']) has(ink, bg, text);
      }
      has('text-on-accent', 'accent', text);
      has('text-muted', 'md-code-bg', text);
      has('text-muted', 'prose-code-bg', text);
      for (const k of ['keyword', 'string', 'number', 'comment', 'function', 'type', 'property', 'punctuation', 'invalid']) {
        has(`syntax-${k}`, 'md-code-bg', text);
        has(`syntax-${k}`, 'selection', text);
      }
      has('text-muted', 'selection', text);
      // The selection as it renders over a code background (the fill is on the text, over the opaque code colour).
      for (const k of ['keyword', 'string', 'number', 'comment', 'function', 'type', 'property', 'punctuation', 'invalid']) has(`syntax-${k}`, 'selection-over-md-code-bg', text);
      // The preview's native selection is the same token, over the preview's own surfaces.
      for (const k of ['text-primary', 'text-muted', 'prose-link']) {
        has(k, 'selection', text);
        has(k, 'selection-over-prose-code-bg', text);
      }
      for (const k of ['keyword', 'string', 'number', 'comment', 'function', 'type', 'property', 'punctuation', 'invalid']) has(`syntax-${k}`, 'selection-over-prose-code-bg', text);
      has('text-primary', 'selection-over-md-code-bg', text);
      has('text-muted', 'selection-over-md-code-bg', text);
      has('md-link', 'selection-over-md-code-bg', text);
      has('md-mark', 'selection-over-md-code-bg', text);
      has('md-link', 'selection', text);
      has('prose-link', 'prose-code-bg', text);
    }
  });
  it('keeps the code background different from the editor background', () => {
    for (const { id, def } of BUILTIN_THEMES) {
      expect(def.syntax['--md-code-bg'], id).not.toBe(def.colors['--bg-editor']);
      expect(def.preview['--prose-code-bg'], id).not.toBe(def.colors['--bg-editor']);
    }
  });
  it('catches a theme that fails', () => {
    const dusk = BUILTIN_THEMES.find((t) => t.id === 'dusk')!.def;
    const bad = { ...dusk, colors: { ...dusk.colors, '--text-muted': '#1c2436' } };
    expect(themeContrast(bad).some((c) => !c.ok && c.fg === 'text-muted')).toBe(true);
  });
});

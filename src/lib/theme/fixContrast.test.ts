import { describe, expect, it } from 'vitest';
import { contrastRatio, fixContrast } from './contrast';
import { hexToOklch, oklchToHex } from './oklch';

describe('OKLCH', () => {
  it('round-trips a colour through hex', () => {
    for (const hex of ['#6d8bff', '#121826', '#ffffff', '#000000', '#9a6400', '#4fc8b8']) {
      const { l, c, h } = hexToOklch(hex)!;
      expect(oklchToHex(l, c, h)).toBe(hex);
    }
  });
  it('knows white and black', () => {
    expect(hexToOklch('#ffffff')!.l).toBeCloseTo(1, 2);
    expect(hexToOklch('#000000')!.l).toBeCloseTo(0, 2);
    expect(hexToOklch('#ff0000')!.h).toBeGreaterThan(20);
    expect(hexToOklch('#ff0000')!.h).toBeLessThan(40);
  });
  it('keeps an out of gamut request inside the gamut by giving up chroma, not hue', () => {
    const hex = oklchToHex(0.95, 0.3, 265);
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(Math.abs(hexToOklch(hex)!.h - 265)).toBeLessThan(8);
  });
});

describe('fixContrast', () => {
  it('leaves a colour that already passes alone', () => {
    expect(fixContrast('#e6eaf2', '#121826', 4.5)).toBe('#e6eaf2');
  });
  it('lightens a dim colour on a dark background until it passes, keeping its hue', () => {
    const out = fixContrast('#3a4a7a', '#121826', 4.5);
    expect(contrastRatio(out, '#121826')).toBeGreaterThanOrEqual(4.5);
    expect(hexToOklch(out)!.l).toBeGreaterThan(hexToOklch('#3a4a7a')!.l);
    expect(Math.abs(hexToOklch(out)!.h - hexToOklch('#3a4a7a')!.h)).toBeLessThan(10);
  });
  it('darkens a pale colour on a light background', () => {
    const out = fixContrast('#f5e9a0', '#ffffff', 4.5);
    expect(contrastRatio(out, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(hexToOklch(out)!.l).toBeLessThan(hexToOklch('#f5e9a0')!.l);
  });
  it('moves as little as it can', () => {
    const out = fixContrast('#808080', '#ffffff', 4.5);
    expect(contrastRatio(out, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(out, '#ffffff')).toBeLessThan(4.8);
  });
  it('reaches black or white when that is all that works, and meets 7:1', () => {
    expect(contrastRatio(fixContrast('#777777', '#ffffff', 7), '#ffffff')).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(fixContrast('#777777', '#000000', 7), '#000000')).toBeGreaterThanOrEqual(7);
  });
  it('works over a translucent selection blend given as a colour', () => {
    const out = fixContrast('#334466', 'rgb(40 50 90)', 4.5);
    expect(contrastRatio(out, 'rgb(40 50 90)')).toBeGreaterThanOrEqual(4.5);
  });
  it('answers with the better extreme when the ratio cannot be met', () => {
    const out = fixContrast('#777777', '#777777', 30);
    expect(['#000000', '#ffffff']).toContain(out);
  });
  it('returns the input for something that is not a colour', () => {
    expect(fixContrast('nope', '#ffffff', 4.5)).toBe('nope');
  });
});

// OKLCH, the colour space the generator works in: equal steps of lightness look equal, and turning the hue keeps
// the lightness. Ottosson's OKLab matrices, sRGB in and out. Small enough to own, so there is no dependency.
import { parseColor } from './contrast';

export interface Oklch {
  /** Lightness, 0 to 1. */
  l: number;
  /** Chroma, 0 to about 0.37 inside sRGB. */
  c: number;
  /** Hue in degrees, 0 to 360. */
  h: number;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** sRGB bytes (0 to 255) to OKLCH. */
export function rgbToOklch(r8: number, g8: number, b8: number): Oklch {
  const r = toLinear(r8 / 255);
  const g = toLinear(g8 / 255);
  const b = toLinear(b8 / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(A, B);
  // A grey has no hue; the hue of a nearly grey colour is noise, so it reads as 0.
  const h = c < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return { l: L, c, h };
}

/** Linear sRGB (not yet clamped) for an OKLCH colour. */
function linearOf(L: number, C: number, H: number): [number, number, number] {
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

const EPS = 1e-4;
const inGamut = ([r, g, b]: [number, number, number]) => [r, g, b].every((v) => v >= -EPS && v <= 1 + EPS);

/** The most chroma, up to `c`, that `l` and `h` can have inside sRGB. */
export function fitChroma(l: number, c: number, h: number): number {
  if (l <= 0 || l >= 1) return 0;
  if (inGamut(linearOf(l, c, h))) return c;
  let lo = 0;
  let hi = c;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(linearOf(l, mid, h))) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** `#rrggbb` for an OKLCH colour; chroma is given up (hue and lightness kept) when sRGB cannot show it. */
export function oklchToHex(l: number, c: number, h: number): string {
  const L = Math.min(1, Math.max(0, l));
  const [r, g, b] = linearOf(L, fitChroma(L, Math.max(0, c), h), h);
  const byte = (v: number) => Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, v))))) * 255);
  return `#${[r, g, b].map((v) => byte(v).toString(16).padStart(2, '0')).join('')}`;
}

/** OKLCH of a colour string; null when it is not a colour. A translucent colour is read as if opaque. */
export function hexToOklch(input: string): Oklch | null {
  const p = parseColor(input);
  return p ? rgbToOklch(p.r, p.g, p.b) : null;
}

/** `#rrggbb` for sRGB bytes. */
export const rgbToHex = (r: number, g: number, b: number): string => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

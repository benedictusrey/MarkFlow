// The numbers and faces the page is drawn with, from the settings. A value outside its limits (a hand-edited
// settings.json) is brought inside them here, so one odd number never costs the rest of its section.
import type { EditorFont, PageWidth } from './settings.svelte';

export const PREVIEW_SIZE = { min: 12, max: 28, default: 17 };
export const PREVIEW_LEADING = { min: 1.3, max: 2.2 };
export const SIDEBAR_WIDTH = { min: 180, max: 480, default: 240 };

export const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

export const MEASURE: Record<PageWidth, string> = { narrow: '56ch', normal: '68ch', wide: '96ch', full: '100%' };
export const EDITOR_FACE: Record<EditorFont, string> = {
  mono: 'var(--font-writing)',
  system: 'var(--font-mono)',
  sans: 'var(--font-ui)',
  serif: 'var(--font-preview-serif)',
};

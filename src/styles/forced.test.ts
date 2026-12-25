import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, 'forced.css'), 'utf8');

/** The text between the braces of the first `@media (forced-colors: active)` rule. */
function forcedBlock(): string {
  const at = css.indexOf('@media (forced-colors: active)');
  if (at < 0) return '';
  let depth = 0;
  for (let i = css.indexOf('{', at); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(css.indexOf('{', at) + 1, i);
  }
  return '';
}
const block = forcedBlock();

/** The declarations of the rule(s) in the block whose selector list names `sel`. */
function declarationsFor(sel: string): string {
  let out = '';
  for (const m of block.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1]!.split(',').some((x) => x.trim() === sel)) out += m[2];
  return out;
}

describe('forced colours', () => {
  it('has a forced-colors: active media block', () => {
    expect(block.length).toBeGreaterThan(200);
  });
  it('covers the chrome, the editor, the preview and the popovers', () => {
    for (const sel of ['.titlebar', '.ribbon', '.status', '.cm-editor', '.cm-gutters', '.mf-preview', '.mf-prose', '.popover', '.dialog']) expect(block, sel).toContain(sel);
  });
  it('speaks in system colours', () => {
    for (const c of ['Canvas', 'CanvasText', 'Highlight', 'ButtonText', 'GrayText']) expect(block, c).toContain(c);
  });
  it('drops custom backgrounds, shadows and decorative colours', () => {
    expect(block).toMatch(/--shadow-popover:\s*none/);
    expect(block).toMatch(/--shadow-raised:\s*none/);
    expect(block).toMatch(/box-shadow:\s*none/);
    expect(block).toMatch(/background-image:\s*none/);
    expect(block).toMatch(/--bg-editor:\s*Canvas/);
    expect(block).toMatch(/--text-primary:\s*CanvasText/);
  });
  it('fills the current File page and the chosen segment of a setting', () => {
    for (const sel of [".backstage [aria-current='page']", '.options > label:has(input:checked)']) expect(declarationsFor(sel), sel).toMatch(/background:\s*Highlight/);
  });
  it('keeps focus rings visible', () => {
    expect(block).toMatch(/:focus-visible[^}]*outline:\s*2px solid Highlight/);
    expect(block).not.toMatch(/outline:\s*(none|0)/);
  });
  it('wins over the theme style (more specific than :root)', () => {
    expect(block).toContain(':root:root');
  });
  it('gives ghost text and AI-marked text a cue that is not a colour', () => {
    expect(declarationsFor('.mf-ghost')).toMatch(/font-style:\s*italic/);
    expect(declarationsFor('.mf-ghost')).toMatch(/text-decoration:[^;]*dotted/);
    expect(declarationsFor('.mf-ai-target')).toMatch(/outline:\s*1px (solid|dashed|dotted) Highlight|text-decoration:[^;]*underline/);
    expect(declarationsFor('.mf-ai-card')).toMatch(/border:\s*1px solid CanvasText/);
  });
  it('covers the dimmed text, the sidebar, tooltips, the notice bar and the mode switch', () => {
    for (const sel of ['.cm-md-dim', 'aside.host', '[role=\'tooltip\']', '.cm-tooltip', '.bar[role=\'status\']', '.bar[role=\'alert\']', '.switch .pill', '.switch .seg[aria-checked=\'true\']']) expect(declarationsFor(sel), sel).not.toBe('');
    expect(declarationsFor('.cm-md-dim')).not.toMatch(/opacity:\s*0?\.[0-3]/);
    expect(declarationsFor('.switch .pill')).toMatch(/background:\s*Highlight/);
  });
  it('keeps the selection visible inside code, where the layer behind the lines is hidden', () => {
    const d = declarationsFor('.cm-md-sel');
    expect(d).toMatch(/outline:\s*1px solid Highlight/);
    expect(d).toMatch(/forced-color-adjust:\s*none/);
    expect(d).toMatch(/background:[^;]*Highlight/);
  });
  it('does not use bare class names that other components share', () => {
    // `.bar` is also the swatch bar of the theme gallery and a docs bar; `.host` the editor's own host; `.pill` and `.seg` are generic.
    for (const sel of ['.bar', '.host', '.pill', '.seg', '.tooltip']) expect(declarationsFor(sel), sel).toBe('');
  });
  it('draws the selection with a fill that lets the text through and an outline that survives', () => {
    const d = declarationsFor('.cm-selectionBackground');
    expect(d).toMatch(/outline:\s*1px solid Highlight/);
    expect(d).toMatch(/forced-color-adjust:\s*none/);
    expect(d).not.toMatch(/background:\s*Highlight\b(?!\))/);
  });
  it('uses no literal colours', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });
});

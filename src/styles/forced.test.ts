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
  it('keeps focus rings visible', () => {
    expect(block).toMatch(/:focus-visible[^}]*outline:\s*2px solid Highlight/);
    expect(block).not.toMatch(/outline:\s*(none|0)/);
  });
  it('wins over the theme style (more specific than :root)', () => {
    expect(block).toContain(':root:root');
  });
  it('uses no literal colours', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });
});

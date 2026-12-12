// Putting a theme on the page: one <style id="mf-theme"> holding `:root{...}` custom properties. The editor, the
// preview and the chrome all read those variables, so a switch is one style recalculation and nothing is rebuilt.
import { LIGHT_BACKGROUND_LUMINANCE, luminance, parseColor } from './contrast';
import { isTokenValue, type ThemeDef } from './schema';

export const THEME_STYLE_ID = 'mf-theme';

/** `dark` or `light`: the kind, and for high contrast the luminance of its editor background. */
export function colorSchemeOf(def: ThemeDef): 'dark' | 'light' {
  if (def.kind !== 'hc') return def.kind;
  const bg = parseColor(def.colors['--bg-editor']);
  // Below this luminance white text beats black text: the background is a dark one.
  return bg && luminance(bg) < LIGHT_BACKGROUND_LUMINANCE ? 'dark' : 'light';
}

/** The rule for a theme. Throws for a value that is not a plain CSS value, so a theme file cannot write other rules. */
export function themeCss(def: ThemeDef): string {
  let css = `:root{color-scheme:${colorSchemeOf(def)};`;
  for (const group of [def.colors, def.syntax, def.preview]) {
    for (const [name, value] of Object.entries(group)) {
      if (!/^--[a-z0-9-]+$/.test(name) || !isTokenValue(name, value)) throw new Error(`theme token ${name} has no usable value`);
      css += `${name}:${value};`;
    }
  }
  return `${css}}`;
}

/** Write the theme's variables, replacing the previous theme's, and say what kind it is for the rules that differ by kind. */
export function applyTheme(def: ThemeDef): void {
  const css = themeCss(def);
  let style = document.getElementById(THEME_STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = THEME_STYLE_ID;
  }
  if (style.textContent !== css) style.textContent = css;
  // After the bundled sheets: they hold the Dusk fallback at the same specificity, and the later rule wins.
  if (document.head.lastElementChild !== style) document.head.append(style);
  document.documentElement.dataset.themeKind = def.kind;
}

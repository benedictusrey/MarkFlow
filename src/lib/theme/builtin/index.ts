// The eight built-in themes, imported eagerly: they are a few kilobytes of JSON and the first paint needs Dusk.
import type { ThemeDef } from '../schema';
import dawn from './dawn.json';
import dusk from './dusk.json';
import fjord from './fjord.json';
import graphite from './graphite.json';
import hcDark from './hc-dark.json';
import hcLight from './hc-light.json';
import linen from './linen.json';
import tidewater from './tidewater.json';

export interface BuiltinTheme {
  id: string;
  def: ThemeDef;
}

const as = (id: string, json: unknown): BuiltinTheme => ({ id, def: json as ThemeDef });

/** In gallery order. */
export const BUILTIN_THEMES: readonly BuiltinTheme[] = [
  as('dusk', dusk),
  as('dawn', dawn),
  as('linen', linen),
  as('graphite', graphite),
  as('tidewater', tidewater),
  as('fjord', fjord),
  as('hc-dark', hcDark),
  as('hc-light', hcLight),
];

/** What follow-the-system picks until the settings say otherwise. */
export const DEFAULT_DARK = 'dusk';
export const DEFAULT_LIGHT = 'dawn';

export function builtinTheme(id: string): ThemeDef | undefined {
  return BUILTIN_THEMES.find((t) => t.id === id)?.def;
}

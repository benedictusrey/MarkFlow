// What a ribbon tab is made of. Definitions name commands by id only: a command's title, icon, shortcut and its
// enabled and checked state come from the registry, so they are the same here as in the palette and the menus.
import type { EditorContext } from '../../editor/context';

export type { EditorContext };

export interface RibbonTabDef {
  id: string;
  /** i18n key of the tab's name. */
  label: string;
  /** The letter KeyTips shows over the tab (File is F). */
  keyTip: string;
  /** Present on contextual tabs: true while the tab belongs on screen. */
  contextual?: (ctx: EditorContext) => boolean;
  groups: RibbonGroupDef[];
}

export interface RibbonGroupDef {
  id: string;
  /** i18n key of the group's name. */
  label: string;
  /** Groups with the lowest priority fold into a flyout first when the window narrows. */
  priority: number;
  /** Icon on the button the group folds into. */
  icon?: string;
  items: RibbonItemDef[];
}

export type RibbonItemDef =
  | { kind: 'button'; command: string; size?: 'large' | 'small'; keyTip?: string; /** i18n key of a shorter name than the command's title. */ label?: string }
  | { kind: 'split'; command: string; menu: string[]; size?: 'large' | 'small'; keyTip?: string }
  | { kind: 'dropdown'; label: string; items: string[]; icon?: string; keyTip?: string }
  | { kind: 'gallery'; source: string; keyTip?: string }
  | { kind: 'custom'; component: string; keyTip?: string };

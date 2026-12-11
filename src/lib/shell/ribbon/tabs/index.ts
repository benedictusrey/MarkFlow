import type { RibbonTabDef } from '../types';
import { homeTab } from './home';
import { insertTab } from './insert';
import { tableTab } from './table';
import { viewTab } from './view';

/** Every tab in the order they are drawn. Contextual ones follow the regular ones. */
export const ribbonTabs: RibbonTabDef[] = [homeTab, insertTab, viewTab, tableTab];

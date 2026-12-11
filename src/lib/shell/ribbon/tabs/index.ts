import type { RibbonTabDef } from '../types';
import { assistTab } from './assist';
import { codeTab } from './code';
import { helpTab } from './help';
import { homeTab } from './home';
import { imageTab } from './image';
import { insertTab } from './insert';
import { linkTab } from './link';
import { reviewTab } from './review';
import { tableTab } from './table';
import { viewTab } from './view';

/** Every tab in the order they are drawn. Contextual ones follow the regular ones. */
export const ribbonTabs: RibbonTabDef[] = [homeTab, insertTab, reviewTab, viewTab, assistTab, helpTab, tableTab, codeTab, imageTab, linkTab];

// The one table from the icon names commands carry (`Command.icon`) to the Lucide components that draw them.
// Each icon is imported by itself, so the bundle holds only the ones listed here.
import type { LucideProps } from '@lucide/svelte';
import type { Component } from 'svelte';
import Bold from '@lucide/svelte/icons/letter-b';
import BookOpen from '@lucide/svelte/icons/book-open';
import ChartBar from '@lucide/svelte/icons/chart-bar';
import Check from '@lucide/svelte/icons/check';
import ChevronDown from '@lucide/svelte/icons/chevron-down';
import ChevronRight from '@lucide/svelte/icons/chevron-right';
import ChevronUp from '@lucide/svelte/icons/chevron-up';
import ClipboardType from '@lucide/svelte/icons/clipboard-type';
import Code from '@lucide/svelte/icons/code';
import Columns2 from '@lucide/svelte/icons/columns-2';
import Copy from '@lucide/svelte/icons/copy';
import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
import FilePlus from '@lucide/svelte/icons/file-plus';
import Folder from '@lucide/svelte/icons/folder';
import FolderOpen from '@lucide/svelte/icons/folder-open';
import Heading1 from '@lucide/svelte/icons/heading-1';
import Heading2 from '@lucide/svelte/icons/heading-2';
import Heading3 from '@lucide/svelte/icons/heading-3';
import Heading4 from '@lucide/svelte/icons/heading-4';
import Heading5 from '@lucide/svelte/icons/heading-5';
import Heading6 from '@lucide/svelte/icons/heading-6';
import Highlighter from '@lucide/svelte/icons/highlighter';
import Italic from '@lucide/svelte/icons/italic';
import Link from '@lucide/svelte/icons/link';
import List from '@lucide/svelte/icons/list';
import ListChecks from '@lucide/svelte/icons/list-checks';
import ListIndentDecrease from '@lucide/svelte/icons/list-indent-decrease';
import ListIndentIncrease from '@lucide/svelte/icons/list-indent-increase';
import ListOrdered from '@lucide/svelte/icons/list-ordered';
import Lock from '@lucide/svelte/icons/lock';
import Minus from '@lucide/svelte/icons/minus';
import Pilcrow from '@lucide/svelte/icons/pilcrow';
import Quote from '@lucide/svelte/icons/quote';
import Redo2 from '@lucide/svelte/icons/redo-2';
import RemoveFormatting from '@lucide/svelte/icons/remove-formatting';
import Save from '@lucide/svelte/icons/save';
import SaveAll from '@lucide/svelte/icons/save-all';
import Search from '@lucide/svelte/icons/search';
import SquareCode from '@lucide/svelte/icons/square-code';
import Strikethrough from '@lucide/svelte/icons/strikethrough';
import Table from '@lucide/svelte/icons/table';
import TableProperties from '@lucide/svelte/icons/table-properties';
import Undo2 from '@lucide/svelte/icons/undo-2';
import X from '@lucide/svelte/icons/x';

export type IconComponent = Component<LucideProps>;

export const icons: Readonly<Record<string, IconComponent>> = {
  'bar-chart': ChartBar,
  'book-open': BookOpen,
  'chevron-down': ChevronDown,
  'chevron-right': ChevronRight,
  'chevron-up': ChevronUp,
  'clipboard-type': ClipboardType,
  'columns-2': Columns2,
  'corner-down-right': CornerDownRight,
  'file-plus': FilePlus,
  'folder-open': FolderOpen,
  'heading-1': Heading1,
  'heading-2': Heading2,
  'heading-3': Heading3,
  'heading-4': Heading4,
  'heading-5': Heading5,
  'heading-6': Heading6,
  'indent-decrease': ListIndentDecrease,
  'indent-increase': ListIndentIncrease,
  'list-checks': ListChecks,
  'list-ordered': ListOrdered,
  'remove-formatting': RemoveFormatting,
  'save-all': SaveAll,
  'square-code': SquareCode,
  'table-properties': TableProperties,
  'undo-2': Undo2,
  'redo-2': Redo2,
  bold: Bold,
  check: Check,
  code: Code,
  copy: Copy,
  folder: Folder,
  highlighter: Highlighter,
  italic: Italic,
  link: Link,
  list: List,
  lock: Lock,
  minus: Minus,
  pilcrow: Pilcrow,
  quote: Quote,
  save: Save,
  search: Search,
  strikethrough: Strikethrough,
  table: Table,
  x: X,
};

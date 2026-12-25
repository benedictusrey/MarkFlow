// The one table from the icon names commands carry (`Command.icon`) to the Lucide components that draw them.
// Each icon is imported by itself, so the bundle holds only the ones listed here.
import type { LucideProps } from '@lucide/svelte';
import type { Component } from 'svelte';
import ArrowRightLeft from '@lucide/svelte/icons/arrow-right-left';
import Asterisk from '@lucide/svelte/icons/asterisk';
import Bookmark from '@lucide/svelte/icons/bookmark';
import Boxes from '@lucide/svelte/icons/boxes';
import Calendar from '@lucide/svelte/icons/calendar';
import CalendarDays from '@lucide/svelte/icons/calendar-days';
import ChartGantt from '@lucide/svelte/icons/chart-gantt';
import ChevronsDownUp from '@lucide/svelte/icons/chevrons-down-up';
import ClipboardPaste from '@lucide/svelte/icons/clipboard-paste';
import ClipboardPlus from '@lucide/svelte/icons/clipboard-plus';
import Clock from '@lucide/svelte/icons/clock';
import FileCode from '@lucide/svelte/icons/file-code';
import FilePen from '@lucide/svelte/icons/file-pen';
import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
import Focus from '@lucide/svelte/icons/focus';
import Heading from '@lucide/svelte/icons/heading';
import Home from '@lucide/svelte/icons/home';
import Image from '@lucide/svelte/icons/image';
import ImageDown from '@lucide/svelte/icons/image-down';
import Info from '@lucide/svelte/icons/info';
import Keyboard from '@lucide/svelte/icons/keyboard';
import Lightbulb from '@lucide/svelte/icons/lightbulb';
import ListTree from '@lucide/svelte/icons/list-tree';
import MessageSquareCode from '@lucide/svelte/icons/message-square-code';
import MessageSquareWarning from '@lucide/svelte/icons/message-square-warning';
import OctagonAlert from '@lucide/svelte/icons/octagon-alert';
import Omega from '@lucide/svelte/icons/omega';
import Replace from '@lucide/svelte/icons/replace';
import Scissors from '@lucide/svelte/icons/scissors';
import Sigma from '@lucide/svelte/icons/sigma';
import Smile from '@lucide/svelte/icons/smile';
import SquareSigma from '@lucide/svelte/icons/square-sigma';
import StickyNote from '@lucide/svelte/icons/sticky-note';
import Subscript from '@lucide/svelte/icons/subscript';
import Superscript from '@lucide/svelte/icons/superscript';
import Text from '@lucide/svelte/icons/text';
import TextCursorInput from '@lucide/svelte/icons/text-cursor-input';
import TextSelect from '@lucide/svelte/icons/text-select';
import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
import Workflow from '@lucide/svelte/icons/workflow';
import ChartBar from '@lucide/svelte/icons/chart-bar';
import ChevronDown from '@lucide/svelte/icons/chevron-down';
import ChevronRight from '@lucide/svelte/icons/chevron-right';
import ChevronUp from '@lucide/svelte/icons/chevron-up';
import ClipboardType from '@lucide/svelte/icons/clipboard-type';
import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
import FilePlus from '@lucide/svelte/icons/file-plus';
import FolderOpen from '@lucide/svelte/icons/folder-open';
import Heading1 from '@lucide/svelte/icons/heading-1';
import Heading2 from '@lucide/svelte/icons/heading-2';
import Heading3 from '@lucide/svelte/icons/heading-3';
import Heading4 from '@lucide/svelte/icons/heading-4';
import Heading5 from '@lucide/svelte/icons/heading-5';
import Heading6 from '@lucide/svelte/icons/heading-6';
import ListIndentDecrease from '@lucide/svelte/icons/list-indent-decrease';
import ListIndentIncrease from '@lucide/svelte/icons/list-indent-increase';
import ListChecks from '@lucide/svelte/icons/list-checks';
import ListOrdered from '@lucide/svelte/icons/list-ordered';
import RemoveFormatting from '@lucide/svelte/icons/remove-formatting';
import SaveAll from '@lucide/svelte/icons/save-all';
import SquareCode from '@lucide/svelte/icons/square-code';
import TableProperties from '@lucide/svelte/icons/table-properties';
import Undo2 from '@lucide/svelte/icons/undo-2';
import Redo2 from '@lucide/svelte/icons/redo-2';
import Bold from '@lucide/svelte/icons/letter-b';
import Check from '@lucide/svelte/icons/check';
import Code from '@lucide/svelte/icons/code';
import Copy from '@lucide/svelte/icons/copy';
import Folder from '@lucide/svelte/icons/folder';
import Highlighter from '@lucide/svelte/icons/highlighter';
import Italic from '@lucide/svelte/icons/italic';
import Link from '@lucide/svelte/icons/link';
import List from '@lucide/svelte/icons/list';
import Minus from '@lucide/svelte/icons/minus';
import Blocks from '@lucide/svelte/icons/blocks';
import Pin from '@lucide/svelte/icons/pin';
import Star from '@lucide/svelte/icons/star';
import Pilcrow from '@lucide/svelte/icons/pilcrow';
import Quote from '@lucide/svelte/icons/quote';
import Save from '@lucide/svelte/icons/save';
import Search from '@lucide/svelte/icons/search';
import Strikethrough from '@lucide/svelte/icons/strikethrough';
import Table from '@lucide/svelte/icons/table';
import X from '@lucide/svelte/icons/x';

export type IconComponent = Component<LucideProps>;

/** The icons the first screen needs; the rest are in their own chunk (see lazyIcons.ts). */
export const icons: Readonly<Record<string, IconComponent>> = {
  'arrow-right-left': ArrowRightLeft,
  'asterisk': Asterisk,
  'bookmark': Bookmark,
  'boxes': Boxes,
  'calendar': Calendar,
  'calendar-days': CalendarDays,
  'chart-gantt': ChartGantt,
  'chevrons-down-up': ChevronsDownUp,
  'clipboard-paste': ClipboardPaste,
  'clipboard-plus': ClipboardPlus,
  'clock': Clock,
  'file-code': FileCode,
  'file-pen': FilePen,
  'file-spreadsheet': FileSpreadsheet,
  'focus': Focus,
  'heading': Heading,
  'home': Home,
  'image': Image,
  'image-down': ImageDown,
  'info': Info,
  'keyboard': Keyboard,
  'lightbulb': Lightbulb,
  'list-tree': ListTree,
  'message-square-code': MessageSquareCode,
  'message-square-warning': MessageSquareWarning,
  'octagon-alert': OctagonAlert,
  'omega': Omega,
  'replace': Replace,
  'scissors': Scissors,
  'sigma': Sigma,
  'smile': Smile,
  'square-sigma': SquareSigma,
  'sticky-note': StickyNote,
  'subscript': Subscript,
  'superscript': Superscript,
  'text': Text,
  'text-cursor-input': TextCursorInput,
  'text-select': TextSelect,
  'triangle-alert': TriangleAlert,
  'workflow': Workflow,
  'bar-chart': ChartBar,
  'chevron-down': ChevronDown,
  'chevron-right': ChevronRight,
  'chevron-up': ChevronUp,
  'clipboard-type': ClipboardType,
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
  'bold': Bold,
  'check': Check,
  'code': Code,
  'copy': Copy,
  'folder': Folder,
  'highlighter': Highlighter,
  'italic': Italic,
  'link': Link,
  'list': List,
  'minus': Minus,
  'pilcrow': Pilcrow,
  'blocks': Blocks,
  'pin': Pin,
  'star': Star,
  'quote': Quote,
  'save': Save,
  'search': Search,
  'strikethrough': Strikethrough,
  'table': Table,
  'x': X,
};

/** Names that live in the lazy chunk. */
export const lazyIconNames: ReadonlySet<string> = new Set([
  'align-vertical-justify-center',
  'arrow-down-a-z',
  'arrow-up-z-a',
  'between-horizontal-end',
  'between-horizontal-start',
  'between-vertical-end',
  'between-vertical-start',
  'book-open-text',
  'book-plus',
  'braces',
  'briefcase',
  'bug',
  'columns-3',
  'external-link',
  'eye-off',
  'file-search',
  'file-text',
  'file-type',
  'folder-plus',
  'folder-search',
  'folder-tree',
  'git-compare',
  'glasses',
  'hash',
  'history',
  'languages',
  'link-2',
  'maximize',
  'maximize-2',
  'message-circle-question',
  'minimize',
  'minimize-2',
  'paintbrush',
  'palette',
  'panel-right',
  'party-popper',
  'pen-line',
  'pencil',
  'printer',
  'refresh-cw',
  'rotate-ccw',
  'rows-3',
  'scaling',
  'settings',
  'shield-check',
  'sparkle',
  'sparkles',
  'spell-check',
  'sun-moon',
  'table-2',
  'terminal',
  'text-align-center',
  'text-align-end',
  'text-align-start',
  'text-quote',
  'text-wrap',
  'unlink',
  'user-round',
  'volume-1',
  'wand-sparkles',
  'zap',
  'zoom-in',
  'zoom-out',
  'book-open',
  'columns-2',
  'lock',
]);

export const hasIcon = (name: string): boolean => name in icons || lazyIconNames.has(name);

let loading: Promise<Readonly<Record<string, IconComponent>>> | null = null;
/** Fetch the icons of the tabs that are not on screen at the start; once. */
export function loadLazyIcons(): Promise<Readonly<Record<string, IconComponent>>> {
  loading ??= import('./lazyIcons').then((m) => m.lazyIcons);
  return loading;
}

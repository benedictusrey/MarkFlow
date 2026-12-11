import type { IconComponent } from './icons';
import AlignVerticalJustifyCenter from '@lucide/svelte/icons/align-vertical-justify-center';
import ArrowDownAZ from '@lucide/svelte/icons/arrow-down-a-z';
import ArrowUpZA from '@lucide/svelte/icons/arrow-up-z-a';
import BetweenHorizontalEnd from '@lucide/svelte/icons/between-horizontal-end';
import BetweenHorizontalStart from '@lucide/svelte/icons/between-horizontal-start';
import BetweenVerticalEnd from '@lucide/svelte/icons/between-vertical-end';
import BetweenVerticalStart from '@lucide/svelte/icons/between-vertical-start';
import BookOpenText from '@lucide/svelte/icons/book-open-text';
import BookPlus from '@lucide/svelte/icons/book-plus';
import Braces from '@lucide/svelte/icons/braces';
import Briefcase from '@lucide/svelte/icons/briefcase';
import Bug from '@lucide/svelte/icons/bug';
import Columns3 from '@lucide/svelte/icons/columns-3';
import ExternalLink from '@lucide/svelte/icons/external-link';
import EyeOff from '@lucide/svelte/icons/eye-off';
import FileSearch from '@lucide/svelte/icons/file-search';
import FileText from '@lucide/svelte/icons/file-text';
import FileType from '@lucide/svelte/icons/file-type';
import FolderPlus from '@lucide/svelte/icons/folder-plus';
import FolderSearch from '@lucide/svelte/icons/folder-search';
import FolderTree from '@lucide/svelte/icons/folder-tree';
import GitCompare from '@lucide/svelte/icons/git-compare';
import Glasses from '@lucide/svelte/icons/glasses';
import Hash from '@lucide/svelte/icons/hash';
import History from '@lucide/svelte/icons/history';
import Languages from '@lucide/svelte/icons/languages';
import Link2 from '@lucide/svelte/icons/link-2';
import Maximize from '@lucide/svelte/icons/maximize';
import Maximize2 from '@lucide/svelte/icons/maximize-2';
import MessageCircleQuestion from '@lucide/svelte/icons/message-circle-question';
import Minimize from '@lucide/svelte/icons/minimize';
import Minimize2 from '@lucide/svelte/icons/minimize-2';
import Paintbrush from '@lucide/svelte/icons/paintbrush';
import Palette from '@lucide/svelte/icons/palette';
import PanelRight from '@lucide/svelte/icons/panel-right';
import PartyPopper from '@lucide/svelte/icons/party-popper';
import PenLine from '@lucide/svelte/icons/pen-line';
import Pencil from '@lucide/svelte/icons/pencil';
import Printer from '@lucide/svelte/icons/printer';
import RefreshCw from '@lucide/svelte/icons/refresh-cw';
import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
import Rows3 from '@lucide/svelte/icons/rows-3';
import Scaling from '@lucide/svelte/icons/scaling';
import Settings from '@lucide/svelte/icons/settings';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import Sparkle from '@lucide/svelte/icons/sparkle';
import Sparkles from '@lucide/svelte/icons/sparkles';
import SpellCheck from '@lucide/svelte/icons/spell-check';
import SunMoon from '@lucide/svelte/icons/sun-moon';
import Table2 from '@lucide/svelte/icons/table-2';
import Terminal from '@lucide/svelte/icons/terminal';
import TextAlignCenter from '@lucide/svelte/icons/text-align-center';
import TextAlignEnd from '@lucide/svelte/icons/text-align-end';
import TextAlignStart from '@lucide/svelte/icons/text-align-start';
import TextQuote from '@lucide/svelte/icons/text-quote';
import TextWrap from '@lucide/svelte/icons/text-wrap';
import Unlink from '@lucide/svelte/icons/unlink';
import UserRound from '@lucide/svelte/icons/user-round';
import Volume1 from '@lucide/svelte/icons/volume-1';
import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
import Zap from '@lucide/svelte/icons/zap';
import ZoomIn from '@lucide/svelte/icons/zoom-in';
import ZoomOut from '@lucide/svelte/icons/zoom-out';
import BookOpen from '@lucide/svelte/icons/book-open';
import Columns2 from '@lucide/svelte/icons/columns-2';
import Lock from '@lucide/svelte/icons/lock';

/** Icons used only by the later tabs, the contextual tabs, Help and the dialogs: a chunk of its own. */
export const lazyIcons: Readonly<Record<string, IconComponent>> = {
  'align-vertical-justify-center': AlignVerticalJustifyCenter,
  'arrow-down-a-z': ArrowDownAZ,
  'arrow-up-z-a': ArrowUpZA,
  'between-horizontal-end': BetweenHorizontalEnd,
  'between-horizontal-start': BetweenHorizontalStart,
  'between-vertical-end': BetweenVerticalEnd,
  'between-vertical-start': BetweenVerticalStart,
  'book-open-text': BookOpenText,
  'book-plus': BookPlus,
  'braces': Braces,
  'briefcase': Briefcase,
  'bug': Bug,
  'columns-3': Columns3,
  'external-link': ExternalLink,
  'eye-off': EyeOff,
  'file-search': FileSearch,
  'file-text': FileText,
  'file-type': FileType,
  'folder-plus': FolderPlus,
  'folder-search': FolderSearch,
  'folder-tree': FolderTree,
  'git-compare': GitCompare,
  'glasses': Glasses,
  'hash': Hash,
  'history': History,
  'languages': Languages,
  'link-2': Link2,
  'maximize': Maximize,
  'maximize-2': Maximize2,
  'message-circle-question': MessageCircleQuestion,
  'minimize': Minimize,
  'minimize-2': Minimize2,
  'paintbrush': Paintbrush,
  'palette': Palette,
  'panel-right': PanelRight,
  'party-popper': PartyPopper,
  'pen-line': PenLine,
  'pencil': Pencil,
  'printer': Printer,
  'refresh-cw': RefreshCw,
  'rotate-ccw': RotateCcw,
  'rows-3': Rows3,
  'scaling': Scaling,
  'settings': Settings,
  'shield-check': ShieldCheck,
  'sparkle': Sparkle,
  'sparkles': Sparkles,
  'spell-check': SpellCheck,
  'sun-moon': SunMoon,
  'table-2': Table2,
  'terminal': Terminal,
  'text-align-center': TextAlignCenter,
  'text-align-end': TextAlignEnd,
  'text-align-start': TextAlignStart,
  'text-quote': TextQuote,
  'text-wrap': TextWrap,
  'unlink': Unlink,
  'user-round': UserRound,
  'volume-1': Volume1,
  'wand-sparkles': WandSparkles,
  'zap': Zap,
  'zoom-in': ZoomIn,
  'zoom-out': ZoomOut,
  'book-open': BookOpen,
  'columns-2': Columns2,
  'lock': Lock,
};

// KeyTips: tap Alt (or press F10) and every tab shows a letter; a letter picks the tab and its commands show
// theirs; a letter runs a command, or opens a menu or a folded group, which shows its own. Esc steps back one
// level, then leaves. Everything here is driven by what is on screen: the elements that can be reached carry
// `data-tip*` attributes, so the badges always match the buttons the user sees.
import { tick } from 'svelte';
import { execute } from '../../commands/registry';
import { settings } from '../../state/settings.svelte';
import { isModalOpen } from '../../state/modal';
import { isAltSuppressed } from '../altGuard';
import { assignKeyTips } from './adapt';
import { ribbon, selectTab } from './state.svelte';

export type TipLevel = 'off' | 'tabs' | 'items' | 'flyout';

export interface Badge {
  /** The id of the element it belongs to (`data-tip-id`). */
  id: string;
  tip: string;
  x: number;
  y: number;
  /** The command is not available now: the badge is shown dimmed and does nothing. */
  disabled: boolean;
}

export const keyTips = $state({ level: 'off' as TipLevel, badges: [] as Badge[], typed: '' });

const targets = new Map<string, HTMLElement>();
let returnTo: HTMLElement | null = null;

const strip = () => document.querySelector<HTMLElement>('[data-keytips="strip"]');
const panel = () => document.querySelector<HTMLElement>('[data-keytips="panel"]');
const flyout = () => document.querySelector<HTMLElement>('[data-keytips="flyout"]');

/** Is the button on screen at the group's present level (a folded group shows its one button, not its items)? */
function shownInPanel(el: HTMLElement): boolean {
  if (el.closest('[data-keytips="flyout"]')) return false;
  const group = el.closest<HTMLElement>('.group');
  if (!group) return true;
  return el.classList.contains('flyout-btn') ? group.dataset.level === 'flyout' : group.dataset.level !== 'flyout';
}

function show(container: Element | null, level: TipLevel, keep: (el: HTMLElement) => boolean): void {
  targets.clear();
  const els = container ? [...container.querySelectorAll<HTMLElement>('[data-tip]')].filter(keep) : [];
  const tips = assignKeyTips(els.map((el) => ({ id: el.dataset.tipId!, label: el.dataset.tipLabel ?? '', keyTip: el.dataset.tipPref || undefined })));
  const badges: Badge[] = [];
  for (const el of els) {
    const id = el.dataset.tipId!;
    const tip = tips.get(id);
    if (!tip) continue;
    const r = el.getBoundingClientRect();
    targets.set(id, el);
    badges.push({ id, tip, x: Math.round(r.left + r.width / 2), y: Math.round(r.bottom - (el.dataset.tipKind === 'tab' ? 6 : 12)), disabled: (el as HTMLButtonElement).disabled === true });
  }
  keyTips.badges = badges;
  keyTips.typed = '';
  keyTips.level = level;
}

const showTabs = () => show(strip(), 'tabs', () => true);
const showItems = () => show(panel(), 'items', shownInPanel);
const showFlyout = () => show(flyout(), 'flyout', () => true);

export function dismissKeyTips(keepFlyout = false): void {
  if (keyTips.level === 'off') return;
  const wasItems = keyTips.level !== 'tabs';
  keyTips.level = 'off';
  keyTips.badges = [];
  keyTips.typed = '';
  targets.clear();
  if (!keepFlyout) ribbon.flyout = null;
  if (wasItems && !keepFlyout && settings.ui.ribbonMode === 'autoHide') ribbon.open = false;
  if (keepFlyout) {
    returnTo = null;
    return;
  }
  // The focus was never taken from the document; it only needs bringing back when a menu or flyout had it.
  if (returnTo?.isConnected && (!document.activeElement || document.activeElement === document.body || document.activeElement.closest('[role="dialog"], [role="menu"]'))) returnTo.focus();
  returnTo = null;
}

/** One level back: the flyout to the commands, the commands to the tabs, the tabs to nothing. */
async function back(): Promise<void> {
  if (keyTips.level === 'flyout') {
    ribbon.flyout = null;
    returnTo?.isConnected && returnTo.focus();
    await tick();
    showItems();
  } else if (keyTips.level === 'items') {
    if (settings.ui.ribbonMode === 'autoHide') ribbon.open = false;
    await tick();
    showTabs();
  } else dismissKeyTips();
}

function start(): void {
  returnTo = document.activeElement as HTMLElement | null;
  showTabs();
}

async function activate(el: HTMLElement): Promise<void> {
  const kind = el.dataset.tipKind;
  if (kind === 'tab') {
    selectTab(el.dataset.tabId!, 'keyboard');
    if (settings.ui.ribbonMode === 'autoHide') ribbon.open = true;
    await tick();
    showItems();
  } else if (kind === 'flyout') {
    el.click();
    await tick();
    await tick();
    showFlyout();
  } else if (kind === 'menu') {
    dismissKeyTips();
    el.click();
  } else if (el.dataset.cmd) {
    const id = el.dataset.cmd;
    dismissKeyTips();
    void execute(id, undefined, 'shortcut');
  }
}

function onTyped(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopImmediatePropagation();
    void back();
    return;
  }
  if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta' || e.key === 'Alt' || e.key === 'CapsLock') return;
  if (e.ctrlKey || e.metaKey || e.altKey || !/^[a-z0-9]$/i.test(e.key)) {
    // A shortcut or a movement key: it is not for the badges. It goes through; the badges go away.
    dismissKeyTips();
    return;
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  const typed = keyTips.typed + e.key.toUpperCase();
  const hits = keyTips.badges.filter((b) => b.tip.startsWith(typed));
  const exact = hits.find((b) => b.tip === typed);
  if (exact) {
    const el = targets.get(exact.id);
    if (exact.disabled || !el) {
      keyTips.typed = '';
      return;
    }
    void activate(el);
  } else if (hits.length) keyTips.typed = typed;
  else dismissKeyTips();
}

/** Listen on `win` for the keys that open and drive KeyTips. Returns a function that stops listening. */
export function bindKeyTips(win: Window): () => void {
  // An Alt that went down with nothing else between it and its release is a tap.
  let altDown = false;
  let altTap = false;

  const usable = () => !isModalOpen() && !isAltSuppressed();
  const toggle = () => (keyTips.level === 'off' ? start() : dismissKeyTips());

  const keydown = (ev: Event) => {
    const e = ev as KeyboardEvent;
    if (e.isComposing || e.key === 'Process') return dismissKeyTips();
    if (isModalOpen()) return dismissKeyTips();
    if (e.key === 'Alt') {
      if (!e.repeat) {
        altDown = true;
        altTap = usable() && !e.ctrlKey && !e.shiftKey && !e.metaKey;
      }
      return;
    }
    if (altDown) altTap = false;
    if (e.key === 'F10' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
      if (!usable()) return;
      e.preventDefault();
      toggle();
      return;
    }
    if (keyTips.level !== 'off') onTyped(e);
  };
  const keyup = (ev: Event) => {
    const e = ev as KeyboardEvent;
    if (e.key !== 'Alt') return;
    const tap = altDown && altTap && usable();
    altDown = false;
    altTap = false;
    if (!tap) return;
    // Keep the browser from taking the tap as a request for its own menu.
    e.preventDefault();
    toggle();
  };
  const lost = () => {
    altDown = false;
    altTap = false;
    dismissKeyTips();
  };
  const pointer = (e: Event) => {
    // Alt held for a click or a drag is not a tap.
    altTap = false;
    // A press inside the open flyout must reach its button: only the badges go.
    dismissKeyTips(e.target instanceof Element && e.target.closest('[data-keytips="flyout"]') !== null);
  };
  const wheel = () => (altTap = false);

  win.addEventListener('keydown', keydown, true);
  win.addEventListener('keyup', keyup, true);
  win.addEventListener('blur', lost);
  win.addEventListener('pointerdown', pointer, true);
  win.addEventListener('compositionstart', pointer, true);
  win.addEventListener('wheel', wheel, true);
  return () => {
    win.removeEventListener('keydown', keydown, true);
    win.removeEventListener('keyup', keyup, true);
    win.removeEventListener('blur', lost);
    win.removeEventListener('pointerdown', pointer, true);
    win.removeEventListener('compositionstart', pointer, true);
    win.removeEventListener('wheel', wheel, true);
    dismissKeyTips();
  };
}

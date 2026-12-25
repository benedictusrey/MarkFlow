<script lang="ts">
  import { onMount } from 'svelte';
  import { effectiveKeys, formatKeys } from '../commands/keymap';
  import { execute, getContext } from '../commands/registry';
  import { t } from '../i18n/t';
  import ModeSwitch from '../reader/ModeSwitch.svelte';
  import { documents } from '../state/documents.svelte';
  import { ui } from '../state/ui.svelte';
  import Icon from './Icon.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import { pathItems } from './pathActions';

  const DRAG_THRESHOLD = 4;

  let menu = $state<{ id: string; anchor: HTMLElement } | null>(null);

  // Shift+F10 and the Menu key arrive here as well: the browser turns them into the same event on the focused tab.
  function oncontextmenu(e: MouseEvent, id: string) {
    e.preventDefault();
    menu = { id, anchor: (e.currentTarget as HTMLElement).querySelector<HTMLElement>('[role="tab"]')! };
  }

  function menuItems(id: string): Array<MenuItem | null> {
    const i = documents.list.findIndex((d) => d.id === id);
    const doc = documents.list[i];
    if (!doc) return [];
    const keys = (command: string) => formatKeys(effectiveKeys(command), getContext().platform) || undefined;
    return [
      { label: t('tabs.closeThis'), keys: keys('file.close'), run: () => void documents.close(id) },
      { label: t('file.closeOthers'), disabled: !documents.list.some((d) => d.id !== id && !d.pinned), run: () => void documents.closeOthers(id) },
      { label: t('tabs.closeRight'), disabled: !documents.list.slice(i + 1).some((d) => !d.pinned), run: () => void documents.closeRight(id) },
      { label: t('file.reopenClosed'), keys: keys('file.reopenClosed'), disabled: documents.closed.length === 0, run: () => void documents.reopenClosed() },
      null,
      { label: t(doc.pinned ? 'tabs.unpin' : 'file.pin'), run: () => documents.togglePin(id) },
      null,
      ...pathItems(doc.path),
    ];
  }

  let strip: HTMLDivElement;

  const splitKeys = $derived(formatKeys(effectiveKeys('view.split'), getContext().platform));
  const splitName = $derived(splitKeys ? `${t('split.toggle')} (${splitKeys})` : t('split.toggle'));

  // Drag-to-reorder state. Tabs move with transforms only; the order changes once, on drop.
  let drag = $state<{ id: string; from: number; to: number; dx: number; width: number } | null>(null);
  let settling = $state(false);
  let suppressClick = false;
  let pending: { id: string; index: number; x: number; pointerId: number; rects: DOMRect[] } | null = null;

  // The active tab is always on screen, also with more tabs than fit.
  $effect(() => {
    void documents.activeId;
    void documents.list.length;
    strip.querySelector<HTMLElement>('.tab.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });

  function offsetFor(index: number): number {
    if (!drag) return 0;
    if (index === drag.from) return drag.dx;
    if (drag.from < drag.to && index > drag.from && index <= drag.to) return -drag.width;
    if (drag.from > drag.to && index >= drag.to && index < drag.from) return drag.width;
    return 0;
  }

  function onpointerdown(e: PointerEvent, id: string, index: number) {
    if (e.button !== 0) return;
    suppressClick = false;
    const rects = [...strip.querySelectorAll<HTMLElement>('.tab')].map((el) => el.getBoundingClientRect());
    pending = { id, index, x: e.clientX, pointerId: e.pointerId, rects };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onpointermove(e: PointerEvent) {
    if (!pending || e.pointerId !== pending.pointerId) return;
    const dx = e.clientX - pending.x;
    if (!drag && Math.abs(dx) < DRAG_THRESHOLD) return;
    const mine = pending.rects[pending.index]!;
    const centre = mine.left + mine.width / 2 + dx;
    let to = pending.index;
    pending.rects.forEach((r, i) => {
      if (centre > r.left && centre < r.right) to = i;
    });
    drag = { id: pending.id, from: pending.index, to, dx, width: mine.width };
  }

  function onpointerup(e: PointerEvent) {
    if (!pending || e.pointerId !== pending.pointerId) return;
    const d = drag;
    pending = null;
    if (!d) return;
    suppressClick = true;
    // Commit the new order and clear the transforms in one frame, without animating the swap back.
    settling = true;
    documents.move(d.from, d.to);
    drag = null;
    requestAnimationFrame(() => (settling = false));
  }

  function onpointercancel() {
    pending = null;
    drag = null;
  }

  function select(id: string) {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    documents.activate(id);
  }

  function onauxmousedown(e: MouseEvent) {
    // Stop middle-button autoscroll; the close happens on auxclick.
    if (e.button === 1) e.preventDefault();
  }

  function onauxclick(e: MouseEvent, id: string) {
    if (e.button === 1) {
      e.preventDefault();
      void documents.close(id);
    }
  }

  function ontabkeydown(e: KeyboardEvent, index: number) {
    const n = documents.list.length;
    let next = -1;
    if (e.key === 'ArrowRight') next = (index + 1) % n;
    else if (e.key === 'ArrowLeft') next = (index - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    else if (e.key === 'Delete') {
      e.preventDefault();
      void documents.close(documents.list[index]!.id);
      return;
    }
    if (next === -1) return;
    e.preventDefault();
    // Manual activation: arrows move focus between tabs, Enter or Space selects.
    strip.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  }

  onMount(() => {
    const onkey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'Tab') {
        e.preventDefault();
        documents.cycle(e.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener('keydown', onkey);
    return () => window.removeEventListener('keydown', onkey);
  });
</script>

<div class="bar">
<div class="strip" bind:this={strip} role="tablist" aria-label={t('tabs.label')}>
  {#each documents.list as doc, i (doc.id)}
    {@const active = doc.id === documents.activeId}
    {@const dirty = documents.isDirty(doc.id)}
    <div
      class="tab"
      class:active
      class:dragging={drag?.id === doc.id}
      class:settling
      class:pinned={doc.pinned}
      data-dirty={dirty}
      oncontextmenu={(e) => oncontextmenu(e, doc.id)}
      style:transform={drag ? `translateX(${offsetFor(i)}px)` : undefined}
      onauxclick={(e) => onauxclick(e, doc.id)}
      onmousedown={onauxmousedown}
      role="presentation"
    >
      <button
        type="button"
        class="label"
        role="tab"
        aria-selected={active}
        tabindex={active ? 0 : -1}
        onclick={() => select(doc.id)}
        onkeydown={(e) => ontabkeydown(e, i)}
        onpointerdown={(e) => onpointerdown(e, doc.id, i)}
        onpointermove={onpointermove}
        onpointerup={onpointerup}
        onpointercancel={onpointercancel}
      >
        <span class="name">{doc.name}</span>
        {#if dirty}<span class="sr-only">{t('tabs.unsaved')}</span>{/if}
      </button>
      {#if dirty}<span class="dot" aria-hidden="true"></span>{/if}
      {#if doc.pinned}
      <button type="button" class="close" tabindex="-1" aria-label={t('tabs.unpinName', { name: doc.name })} title={t('tabs.unpin')} onclick={() => documents.togglePin(doc.id)}><Icon name="pin" size={14} /></button>
      {:else}
      <button type="button" class="close" tabindex="-1" aria-label={t('tabs.close', { name: doc.name })} onclick={() => void documents.close(doc.id)}>
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" fill="none" /></svg>
      </button>
      {/if}
    </div>
  {/each}
  <button type="button" class="new" aria-label={t('tabs.new')} onclick={() => void execute('file.new')}>
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" fill="none" /></svg>
  </button>
</div>
<div class="tools">
  {#if ui.locked}
    <button type="button" class="tool lock" aria-label={t('view.locked')} title={t('view.unlock')} onclick={() => void execute('view.lock')}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
    </button>
  {/if}
  <ModeSwitch />
  <button type="button" class="tool" aria-pressed={ui.split} aria-label={splitName} title={splitName} onclick={() => void execute('view.split')}>
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M12 3v18" /></svg>
  </button>
</div>
</div>

{#if menu}
  {@const m = menu}
  <Menu anchor={m.anchor} label={t('tabs.menu')} items={menuItems(m.id)} onclose={() => (menu = null)} />
{/if}

<style>
  .bar {
    display: flex;
    align-items: stretch;
    height: var(--tab-height);
    background: var(--bg-chrome);
  }
  /* Drawn inside, so the tab in front can cover its part of the line and open onto the page. */
  .strip,
  .tools {
    box-shadow: inset 0 -1px 0 var(--border-subtle);
  }
  .tools {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding-inline: var(--space-4);
  }
  .tool {
    display: grid;
    place-items: center;
    inline-size: 28px;
    block-size: 28px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    cursor: default;
  }
  .tool svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .tool:hover {
    color: var(--text-primary);
    background: var(--bg-panel);
  }
  .tool:active {
    opacity: 0.7;
  }
  .tool[aria-pressed='true'] {
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  }
  .tool.lock {
    color: var(--signal-amber-ink);
  }
  .strip {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    align-items: stretch;
    overflow-x: auto;
    overflow-y: hidden;
    padding-inline: var(--space-4);
    scrollbar-width: none;
  }
  .tab {
    position: relative;
    display: flex;
    align-items: center;
    flex: 0 1 180px;
    min-width: 96px;
    max-width: 220px;
    margin-block-start: var(--space-2);
    border: 1px solid transparent;
    border-block-end: 0;
    border-radius: var(--radius-dialog) var(--radius-dialog) 0 0;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-enter);
    touch-action: none;
  }
  .tab.settling {
    transition: none;
  }
  .tab.dragging {
    z-index: 1;
    transition: none;
    background: var(--bg-elevated);
    box-shadow: var(--shadow-popover);
  }
  .tab:hover:not(.active, .dragging) {
    background: var(--bg-panel);
    border-color: var(--border-subtle);
    box-shadow: inset 0 -1px 0 var(--border-subtle);
  }
  .tab.active {
    border-color: var(--border-subtle);
    background: var(--bg-editor);
    color: var(--text-primary);
  }
  .label {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0 var(--space-9) 0 var(--space-5);
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: default;
  }
  .active .label {
    font-weight: 600;
  }
  .label:hover {
    color: var(--text-primary);
  }
  .name {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dot,
  .close {
    position: absolute;
    right: var(--space-3);
    top: 50%;
    width: 20px;
    height: 20px;
    margin-top: -10px;
  }
  .dot::before {
    content: '';
    display: block;
    width: 8px;
    height: 8px;
    margin: 6px;
    border-radius: 50%;
    background: var(--signal-coral);
  }
  .dot {
    pointer-events: none;
    opacity: 1;
    transition: opacity var(--motion-fast);
  }
  .close {
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    opacity: 0;
    transition: opacity var(--motion-fast);
  }
  .tab.pinned:not([data-dirty='true']) .close,
  .tab.active .close,
  .tab:hover .close,
  .tab:focus-within .close,
  .close:focus-visible {
    opacity: 1;
  }
  /* A dirty tab shows its dot in place of the close button until hovered or focused. */
  .tab[data-dirty='true'] .close {
    opacity: 0;
  }
  .tab[data-dirty='true']:hover .close,
  .tab[data-dirty='true']:focus-within .close,
  .tab[data-dirty='true'] .close:focus-visible {
    opacity: 1;
  }
  .tab:hover .dot,
  .tab:focus-within .dot {
    opacity: 0;
  }
  .close:hover {
    background: var(--bg-elevated);
    color: var(--text-primary);
  }
  .close:active {
    opacity: 0.7;
  }
  .new {
    flex: 0 0 34px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition: opacity var(--motion-fast);
  }
  .new:hover {
    color: var(--text-primary);
  }
  .new:active {
    opacity: 0.7;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>

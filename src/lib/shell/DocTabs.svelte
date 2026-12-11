<script lang="ts">
  import { onMount } from 'svelte';
  import { execute } from '../commands/registry';
  import { t } from '../i18n/t';
  import { documents } from '../state/documents.svelte';

  const DRAG_THRESHOLD = 4;

  let strip: HTMLDivElement;

  // Drag-to-reorder state. Tabs move with transforms only; the order changes once, on drop.
  let drag = $state<{ id: string; from: number; to: number; dx: number; width: number } | null>(null);
  let settling = $state(false);
  let suppressClick = false;
  let pending: { id: string; index: number; x: number; pointerId: number; rects: DOMRect[] } | null = null;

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

<div class="strip" bind:this={strip} role="tablist" aria-label={t('tabs.label')}>
  {#each documents.list as doc, i (doc.id)}
    {@const active = doc.id === documents.activeId}
    {@const dirty = documents.isDirty(doc.id)}
    <div
      class="tab"
      class:active
      class:dragging={drag?.id === doc.id}
      class:settling
      data-dirty={dirty}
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
      <button type="button" class="close" tabindex="-1" aria-label={t('tabs.close', { name: doc.name })} onclick={() => void documents.close(doc.id)}>
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" fill="none" /></svg>
      </button>
    </div>
  {/each}
  <button type="button" class="new" aria-label={t('tabs.new')} onclick={() => void execute('file.new')}>
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" fill="none" /></svg>
  </button>
</div>

<style>
  .strip {
    display: flex;
    align-items: stretch;
    height: 34px;
    background: var(--bg-chrome);
    border-bottom: 1px solid var(--border-subtle);
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }
  .tab {
    position: relative;
    display: flex;
    align-items: center;
    flex: 0 1 180px;
    min-width: 96px;
    max-width: 220px;
    color: var(--text-muted);
    border-right: 1px solid var(--border-subtle);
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
  .tab.active {
    background: var(--bg-editor);
    color: var(--text-primary);
  }
  .tab.active::after {
    content: '';
    position: absolute;
    inset: auto 0 0 0;
    height: 2px;
    background: var(--accent);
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

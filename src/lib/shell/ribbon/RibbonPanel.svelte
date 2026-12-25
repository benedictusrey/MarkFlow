<script lang="ts" module>
  import type { GroupFit } from './adapt';
  /** Measured group widths by tab layout and mode: kept for the life of the window, so a tab is measured once. */
  const measured = new Map<string, GroupFit[]>();
</script>

<script lang="ts">
  // One tab's body: its groups in a row. When the row is too wide the groups give way in priority order (labels
  // first, then folding into a flyout button). The widths of every group at every level are measured once per
  // layout (three reads of the row, all before the browser paints) and kept; after that, resizing is arithmetic
  // on those numbers and a few attribute writes, never a measuring loop.
  import { onMount, untrack } from 'svelte';
  import { t } from '../../i18n/t';
  import Icon from '../Icon.svelte';
  import Popover from '../Popover.svelte';
  import { fitLevels, LEVELS, type Level } from './adapt';
  import RibbonItem from './RibbonItem.svelte';
  import { signature, type ResolvedTab } from './resolve';
  import { settings } from '../../state/settings.svelte';
  import { ribbon } from './state.svelte';

  interface Props {
    tab: ResolvedTab;
    simplified: boolean;
  }
  let { tab, simplified }: Props = $props();

  let row: HTMLDivElement;
  const flyoutAnchors: Record<string, HTMLButtonElement | undefined> = $state({});

  let width = 0;
  /** What the widths depend on: the groups, the mode and the size of the controls. */
  const layout = $derived(`${signature(tab)}|${simplified ? 's' : 'c'}|${settings.appearance.density}`);

  const groupEls = () => [...row.querySelectorAll<HTMLElement>(':scope > .group')];

  function measure(): GroupFit[] {
    const els = groupEls();
    const widths = els.map(() => ({}) as Record<Level, number>);
    for (const level of LEVELS) {
      for (const el of els) el.dataset.level = level;
      els.forEach((el, i) => (widths[i]![level] = el.getBoundingClientRect().width));
    }
    for (const el of els) el.dataset.level = 'full';
    return els.map((el, i) => ({ priority: Number(el.dataset.priority), widths: widths[i]! }));
  }

  function fit(): void {
    const fits = measured.get(layout);
    const els = groupEls();
    if (!fits || fits.length !== els.length || width <= 0) return;
    const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
    const levels = fitLevels(fits, width, gap);
    els.forEach((el, i) => {
      if (el.dataset.level === levels[i]) return;
      el.dataset.level = levels[i];
      if (levels[i] !== 'flyout' && ribbon.flyout === el.dataset.group) ribbon.flyout = null;
    });
    syncRoving();
  }

  // Lay out again when what is in the row changes (a command appeared, the mode changed); not before.
  $effect(() => {
    const key = layout;
    untrack(() => {
      if (!row) return;
      if (!measured.has(key)) measured.set(key, measure());
      width = width || row.clientWidth;
      fit();
    });
  });

  // Commands switch on and off as the editor and the caret move; the one tab stop must stay on one that works.
  $effect(() => {
    void ribbon.version;
    untrack(() => row && syncRoving());
  });

  // ---- Keyboard: one tab stop for the panel, arrows between its commands -------------------------------

  /** Can the keyboard land on it: enabled, and showing at the level its group is at. */
  function reachable(el: HTMLElement): boolean {
    if ((el as HTMLButtonElement).disabled) return false;
    if (el.closest('[data-keytips="flyout"]')) return true;
    const group = el.closest<HTMLElement>('.group');
    return !group || el.classList.contains('flyout-btn') === (group.dataset.level === 'flyout');
  }
  const rovers = (scope: ParentNode = row) =>
    [...scope.querySelectorAll<HTMLElement>('[data-roving]')].filter((el) => reachable(el) && (scope !== row || !el.closest('[data-keytips="flyout"]')));

  function syncRoving(): void {
    const all = [...row.querySelectorAll<HTMLElement>('[data-roving]')];
    const live = rovers();
    const stop = live.find((el) => el.getAttribute('tabindex') === '0') ?? live[0];
    for (const el of all) el.setAttribute('tabindex', el === stop ? '0' : '-1');
  }

  function onfocusin(e: FocusEvent) {
    const target = e.target as HTMLElement;
    if (!target.hasAttribute('data-roving') || target.closest('[data-keytips="flyout"]')) return;
    for (const el of row.querySelectorAll<HTMLElement>('[data-roving]')) el.setAttribute('tabindex', el === target ? '0' : '-1');
  }

  /** Arrow keys, Home and End between the commands of `scope`. */
  function moveFocus(e: KeyboardEvent, scope: ParentNode = row): void {
    const list = rovers(scope);
    const at = list.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    let next: number;
    if (e.key === 'ArrowRight') next = (at + 1) % list.length;
    else if (e.key === 'ArrowLeft') next = (at - 1 + list.length) % list.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    else return;
    e.preventDefault();
    list[next]?.focus();
  }

  onMount(() => {
    // Without one (a test environment) the row keeps the layout it was given at mount.
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const w = entries[entries.length - 1]?.contentRect.width ?? 0;
      if (w === width) return;
      width = w;
      fit();
    });
    observer.observe(row);
    return () => observer.disconnect();
  });
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="row" role="toolbar" aria-label={t(tab.label)} data-keytips="panel" bind:this={row} {onfocusin} onkeydown={(e) => moveFocus(e)}>
  {#each tab.groups as g (g.id)}
    <div class="group" role="group" aria-label={t(g.label)} data-group={g.id} data-priority={g.priority} data-level="full">
      <div class="items">
        {#each g.items as item, i (i)}
          <RibbonItem {item} {simplified} />
        {/each}
      </div>
      <button
        type="button"
        class="btn flyout-btn"
        data-roving
        data-tip
        data-tip-id="flyout:{g.id}"
        data-tip-kind="flyout"
        data-tip-label={t(g.label)}
        aria-haspopup="dialog"
        aria-expanded={ribbon.flyout === g.id}
        aria-label={t('ribbon.moreInGroup', { group: t(g.label) })}
        bind:this={flyoutAnchors[g.id]}
        onclick={() => (ribbon.flyout = ribbon.flyout === g.id ? null : g.id)}
      >
        <span class="glyph"><Icon name={g.icon ?? 'chevron-down'} size={simplified ? 16 : 24} /></span>
        <span class="name">{t(g.label)}</span>
        <span class="caret"><Icon name="chevron-down" size={12} /></span>
      </button>
      <span class="glabel" aria-hidden="true">{t(g.label)}</span>
      {#if ribbon.flyout === g.id && flyoutAnchors[g.id]}
        <Popover anchor={flyoutAnchors[g.id]!} role="dialog" label={t(g.label)} placement="below" onclose={() => (ribbon.flyout = ribbon.flyout === g.id ? null : ribbon.flyout)}>
          {#snippet children()}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="items flyout" data-keytips="flyout" onkeydown={(e) => moveFocus(e, e.currentTarget)}>
              {#each g.items as item, i (i)}
                <RibbonItem {item} simplified={false} />
              {/each}
            </div>
          {/snippet}
        </Popover>
      {/if}
    </div>
  {/each}
</div>

<style>
  .row {
    display: flex;
    align-items: stretch;
    inline-size: 100%;
    gap: var(--space-2);
    overflow: hidden;
  }
  .group {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: none;
    padding-inline: var(--space-3);
    border-inline-end: 1px solid var(--border-subtle);
  }
  .group:last-child {
    border-inline-end: 0;
  }
  .items {
    display: grid;
    grid-auto-flow: column;
    grid-template-rows: repeat(3, var(--ribbon-row));
    align-content: start;
    justify-content: start;
    column-gap: var(--space-2);
    block-size: calc(3 * var(--ribbon-row));
  }
  .glabel {
    block-size: 14px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 14px;
    text-align: center;
    white-space: nowrap;
  }

  /* Folded: one button stands for the group. */
  .flyout-btn {
    display: none;
  }
  .group:global([data-level='flyout']) > .items,
  .group:global([data-level='flyout']) > .glabel {
    display: none;
  }
  .group:global([data-level='flyout']) > .flyout-btn {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
    gap: 0;
    block-size: calc(3 * var(--ribbon-row) + 14px);
    min-inline-size: 52px;
    margin: 0;
    padding: 0 var(--space-4);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    cursor: default;
  }
  .flyout-btn:hover {
    background: var(--bg-panel);
  }
  .flyout-btn[aria-expanded='true'] {
    background: var(--bg-panel);
  }
  .flyout-btn:focus-visible {
    outline-offset: -2px;
  }
  .flyout-btn .glyph {
    display: grid;
    place-items: center;
    block-size: calc(3 * var(--ribbon-row) - 20px);
  }
  .flyout-btn .name {
    line-height: 16px;
  }
  .flyout-btn .caret {
    display: grid;
    place-items: center;
    color: var(--text-muted);
    block-size: 12px;
  }

  .flyout {
    grid-auto-flow: column;
    padding: var(--space-2);
  }

  /* One row of icons: no group names, thin dividers. */
  :global(.ribbon[data-mode='simplified']) .items {
    display: flex;
    align-items: center;
    block-size: 32px;
    gap: var(--space-1);
  }
  :global(.ribbon[data-mode='simplified']) .glabel {
    display: none;
  }
  :global(.ribbon[data-mode='simplified']) .group {
    justify-content: center;
  }
  :global(.ribbon[data-mode='simplified']) .group:global([data-level='flyout']) > .flyout-btn {
    block-size: 28px;
    flex-direction: row;
  }
  :global(.ribbon[data-mode='simplified']) .flyout-btn .name {
    display: none;
  }
  :global(.ribbon[data-mode='simplified']) .flyout-btn .glyph {
    block-size: 28px;
    min-inline-size: 28px;
  }
</style>

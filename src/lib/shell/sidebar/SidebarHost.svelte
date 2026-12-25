<script lang="ts">
  // The column beside the page: as wide as the user made it, on the side they chose, open or closed from the settings. The contents slide in with a transform at
  // motion.slow (instantly under reduced motion); a closed sidebar is not in the page at all.
  import { onMount, untrack } from 'svelte';
  import { t } from '../../i18n/t';
  import { settings } from '../../state/settings.svelte';
  import { clamp, SIDEBAR_WIDTH } from '../../state/look';
  import { setSidebarWidth } from '../../state/sidebar.svelte';
  import { loadSidebar, panelOf } from './panels.svelte';

  const Frame = $derived(panelOf('frame'));
  const here = settings.ui.sidebar.open && !!untrack(() => panelOf('frame'));
  let mounted = $state(here);
  let shown = $state(here);
  let host: HTMLElement | undefined = $state();
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let gone = false;

  const slowMs = () => {
    const v = host ? Number.parseFloat(getComputedStyle(host).getPropertyValue('--motion-slow')) : 0;
    return Number.isFinite(v) ? v : 0;
  };

  $effect(() => {
    const open = settings.ui.sidebar.open;
    untrack(() => {
      clearTimeout(exitTimer);
      cancelAnimationFrame(frame);
      if (open) {
        if (mounted) shown = true;
        else {
          void loadSidebar(settings.ui.sidebar.panel).then(() => {
            if (gone || !settings.ui.sidebar.open || mounted) return;
            mounted = true;
            // The first frame of a column that just appeared holds the panel off to the side; the next one lets it in.
            frame = requestAnimationFrame(() => (shown = true));
          });
        }
      } else {
        shown = false;
        const ms = Math.round(slowMs() * 0.75);
        if (ms <= 0) mounted = false;
        else exitTimer = setTimeout(() => (mounted = false), ms);
      }
    });
  });

  const width = $derived(clamp(settings.ui.sidebar.width, SIDEBAR_WIDTH.min, SIDEBAR_WIDTH.max));
  const right = $derived(settings.ui.sidebar.side === 'right');
  const signed = (dx: number) => (right ? -dx : dx);
  let grip: { x: number; width: number } | null = null;

  function gripDown(e: PointerEvent) {
    if (e.button !== 0) return;
    grip = { x: e.clientX, width };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function gripMove(e: PointerEvent) {
    if (grip) setSidebarWidth(grip.width + signed(e.clientX - grip.x), false);
  }
  function gripUp() {
    if (grip) setSidebarWidth(settings.ui.sidebar.width);
    grip = null;
  }
  function gripKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0;
    if (step) setSidebarWidth(width + signed(step));
    else if (e.key === 'Home') setSidebarWidth(SIDEBAR_WIDTH.min);
    else if (e.key === 'End') setSidebarWidth(SIDEBAR_WIDTH.max);
    else return;
    e.preventDefault();
  }

  onMount(() => () => {
    gone = true;
    clearTimeout(exitTimer);
    cancelAnimationFrame(frame);
  });
</script>

{#if mounted && Frame}
  <aside class="host" class:right bind:this={host} style:inline-size="{width}px" aria-label={t('sidebar.label')} inert={!settings.ui.sidebar.open}>
    <div class="slide" class:shown>
      <Frame />
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="grip"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('sidebar.resize')}
      aria-valuemin={SIDEBAR_WIDTH.min}
      aria-valuemax={SIDEBAR_WIDTH.max}
      aria-valuenow={width}
      tabindex="0"
      onpointerdown={gripDown}
      onpointermove={gripMove}
      onpointerup={gripUp}
      onpointercancel={gripUp}
      ondblclick={() => setSidebarWidth(SIDEBAR_WIDTH.default)}
      onkeydown={gripKey}
    ></div>
  </aside>
{/if}

<style>
  .host {
    position: relative;
    flex: none;
    overflow: hidden;
    background: var(--bg-panel);
    border-inline-end: 1px solid var(--border-subtle);
    color: var(--text-primary);
    font-size: var(--text-base);
  }
  .host.right {
    order: 1;
    border-inline: 1px solid var(--border-subtle);
    border-inline-end: 0;
  }
  .grip {
    position: absolute;
    inset-block: 0;
    inset-inline-end: 0;
    inline-size: 6px;
    cursor: col-resize;
    touch-action: none;
  }
  .right .grip {
    inset-inline: 0 auto;
  }
  .grip:hover,
  .grip:focus-visible {
    outline: none;
    background: var(--accent);
  }
  .right .slide {
    --off: 100%;
  }
  .slide {
    block-size: 100%;
    transform: translateX(var(--off, -100%));
    opacity: 0;
    transition:
      transform calc(var(--motion-slow) * 0.75) var(--ease-exit),
      opacity calc(var(--motion-fade) * 0.75) var(--ease-exit);
  }
  .slide.shown {
    transform: none;
    opacity: 1;
    transition:
      transform var(--motion-slow) var(--ease-enter),
      opacity var(--motion-fade) var(--ease-enter);
  }
</style>

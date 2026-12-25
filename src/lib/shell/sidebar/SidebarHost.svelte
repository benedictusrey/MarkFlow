<script lang="ts">
  // The column on the left: 240 px, open or closed from the settings. The contents slide in with a transform at
  // motion.slow (instantly under reduced motion); a closed sidebar is not in the page at all.
  import { onMount, untrack } from 'svelte';
  import { t } from '../../i18n/t';
  import { settings } from '../../state/settings.svelte';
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

  onMount(() => () => {
    gone = true;
    clearTimeout(exitTimer);
    cancelAnimationFrame(frame);
  });
</script>

{#if mounted && Frame}
  <aside class="host" bind:this={host} aria-label={t('sidebar.label')} inert={!shown}>
    <div class="slide" class:shown>
      <Frame />
    </div>
  </aside>
{/if}

<style>
  .host {
    flex: none;
    inline-size: 240px;
    overflow: hidden;
    background: var(--bg-panel);
    border-inline-end: 1px solid var(--border-subtle);
    color: var(--text-primary);
    font-size: var(--text-base);
  }
  .slide {
    block-size: 100%;
    transform: translateX(-100%);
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

<script lang="ts">
  // Shows the ribbon's tooltip: the name, and the shortcut after it. It fades in at motion.base and goes at once.
  import { onMount } from 'svelte';
  import { tooltip } from './tipState.svelte';

  let el: HTMLDivElement | undefined = $state();
  let left = $state(0);
  let open = $state(false);

  // Kept inside the window: centred under the button unless that would cross an edge.
  $effect(() => {
    if (!tooltip.shown || !el) {
      open = false;
      return;
    }
    const half = el.offsetWidth / 2;
    left = Math.max(8 + half, Math.min(tooltip.x, window.innerWidth - 8 - half));
    const frame = requestAnimationFrame(() => (open = true));
    return () => cancelAnimationFrame(frame);
  });

  onMount(() => () => (tooltip.shown = false));
</script>

{#if tooltip.shown}
  <div bind:this={el} class="tooltip" class:open role="tooltip" style:left="{left}px" style:top="{tooltip.y}px">
    <span>{tooltip.title}</span>
    {#if tooltip.keys}<span class="keys">{tooltip.keys}</span>{/if}
  </div>
{/if}

<style>
  .tooltip {
    position: fixed;
    z-index: 60;
    display: flex;
    gap: var(--space-4);
    padding: var(--space-2) var(--space-4);
    background: var(--bg-elevated);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-control);
    box-shadow: var(--shadow-popover);
    color: var(--text-primary);
    font-size: var(--text-sm);
    white-space: nowrap;
    pointer-events: none;
    transform: translateX(-50%);
    opacity: 0;
    transition: opacity var(--motion-fade) var(--ease-enter);
  }
  .tooltip.open {
    opacity: 1;
  }
  .keys {
    color: var(--text-muted);
  }
</style>

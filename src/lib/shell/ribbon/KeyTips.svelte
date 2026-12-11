<script lang="ts">
  // The KeyTip badges: small pills over the tabs and commands. They appear at once (a key opened them).
  import { keyTips } from './tipsController.svelte';

  const shown = $derived(keyTips.badges.filter((b) => b.tip.startsWith(keyTips.typed)));
</script>

{#if keyTips.level !== 'off'}
  <div class="layer" aria-hidden="true">
    {#each shown as b (b.id)}
      <span class="keytip" class:disabled={b.disabled} data-for={b.id} style:left="{b.x}px" style:top="{b.y}px">{#if keyTips.typed}<span class="typed">{keyTips.typed}</span>{b.tip.slice(keyTips.typed.length)}{:else}{b.tip}{/if}</span>
    {/each}
  </div>
{/if}

<style>
  .layer {
    position: fixed;
    inset: 0;
    z-index: 70;
    pointer-events: none;
  }
  .keytip {
    position: absolute;
    transform: translateX(-50%);
    min-inline-size: 16px;
    padding: 0 var(--space-3);
    box-sizing: border-box;
    background: var(--bg-elevated);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-control);
    box-shadow: var(--shadow-raised);
    color: var(--text-primary);
    font-size: var(--text-xs);
    font-weight: 600;
    line-height: 16px;
    text-align: center;
  }
  .keytip.disabled {
    color: var(--text-muted);
    opacity: 0.6;
  }
  .typed {
    color: var(--accent);
  }
</style>

<script lang="ts">
  // One thing the page can do: a verb, a line saying what it does, and its shortcut. Dimmed with the reason when it cannot.
  import type { Snippet } from 'svelte';

  interface Props {
    label: string;
    hint?: string;
    /** The shortcut, as it is written on the keyboard. */
    keys?: string;
    disabled?: boolean;
    /** Why it is dimmed (its tooltip). */
    reason?: string;
    onclick: () => void;
    icon?: Snippet;
  }
  let { label, hint, keys, disabled = false, reason, onclick, icon }: Props = $props();
</script>

<button type="button" class="action" {disabled} title={disabled ? reason : undefined} {onclick}>
  {#if icon}<span class="glyph" aria-hidden="true">{@render icon()}</span>{/if}
  <span class="text">
    <span class="label">{label}</span>
    {#if hint}<span class="hint">{hint}</span>{/if}
  </span>
  {#if keys}<kbd>{keys}</kbd>{/if}
</button>

<style>
  .action {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    inline-size: 100%;
    padding: var(--space-4) var(--space-5);
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .action:hover:not(:disabled) {
    background: var(--bg-panel);
    border-color: var(--border-subtle);
  }
  .action:active:not(:disabled) {
    background: var(--bg-elevated);
  }
  .action:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .action:disabled {
    color: var(--text-muted);
    opacity: 0.6;
  }
  .glyph {
    display: grid;
    place-items: center;
    flex: none;
    inline-size: 20px;
  }
  .text {
    display: grid;
    flex: 1;
    min-inline-size: 0;
  }
  .hint {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  kbd {
    flex: none;
    color: var(--text-muted);
    font: inherit;
    font-size: var(--text-sm);
  }
</style>

<script lang="ts">
  // One thing the page can do: a verb, a line saying what it does, and its shortcut. Dimmed with the reason when it cannot.
  import type { LucideProps } from '@lucide/svelte';
  import type { Component } from 'svelte';

  interface Props {
    label: string;
    hint?: string;
    /** The shortcut, as it is written on the keyboard. */
    keys?: string;
    disabled?: boolean;
    /** Why it is dimmed (its tooltip). */
    reason?: string;
    onclick: () => void;
    icon?: Component<LucideProps>;
    /** What most people come to this page for. */
    primary?: boolean;
  }
  let { label, hint, keys, disabled = false, reason, onclick, icon: Glyph, primary = false }: Props = $props();
</script>

<button type="button" class="action" class:primary {disabled} title={disabled ? reason : undefined} {onclick}>
  {#if Glyph}<Glyph size={20} strokeWidth={1.5} aria-hidden="true" />{/if}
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
    gap: var(--space-6);
    inline-size: 100%;
    min-block-size: 56px;
    padding: var(--space-4) var(--space-6);
    border: 0;
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .action:hover:not(:disabled) {
    background: var(--bg-elevated);
  }
  .action:active:not(:disabled) {
    background: var(--bg-editor);
  }
  .action:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .action:disabled {
    color: var(--text-muted);
    opacity: 0.6;
  }
  .action > :global(svg) {
    flex: none;
    color: var(--text-muted);
  }
  .primary > :global(svg) {
    color: var(--accent);
  }
  .text {
    display: grid;
    flex: 1;
    min-inline-size: 0;
  }
  .label {
    font-size: var(--text-md);
  }
  .primary .label {
    font-weight: 600;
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

<script lang="ts" module>
  export interface MenuItem {
    label: string;
    run: () => void;
    /** The shortcut, as shown. */
    keys?: string;
    disabled?: boolean;
  }
</script>

<script lang="ts">
  // A context menu: the list of actions for the thing that was right-clicked. A null draws a line between groups.
  import Popover from './Popover.svelte';

  interface Props {
    anchor: HTMLElement;
    label: string;
    items: Array<MenuItem | null>;
    onclose: () => void;
  }
  let { anchor, label, items, onclose }: Props = $props();
</script>

<Popover {anchor} role="menu" {label} placement="below" {onclose}>
  {#snippet children(close)}
    {#each items as item, i (item?.label ?? i)}
      {#if item}
        <button
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onclick={() => {
            // The focus goes back first, so an action that moves it has the last word.
            close();
            item.run();
          }}
        >
          <span>{item.label}</span>
          {#if item.keys}<span class="keys">{item.keys}</span>{/if}
        </button>
      {:else}
        <div class="line" role="separator"></div>
      {/if}
    {/each}
  {/snippet}
</Popover>

<style>
  button {
    display: flex;
    justify-content: space-between;
    gap: var(--space-7);
    inline-size: 100%;
    padding: var(--space-2) var(--space-5);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    white-space: nowrap;
    cursor: default;
  }
  button:hover:enabled,
  button:focus-visible {
    background: var(--bg-panel);
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  button:disabled,
  .keys {
    color: var(--text-muted);
  }
  .line {
    margin: var(--space-2) var(--space-3);
    border-block-start: 1px solid var(--border-subtle);
  }
</style>

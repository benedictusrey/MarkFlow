<script lang="ts">
  export interface BarAction {
    label: string;
    run: () => void;
    /** Shown dimmed and not clickable (a way forward that is not there yet). */
    disabled?: boolean;
    title?: string;
  }
  interface Props {
    tone: 'info' | 'warning' | 'error';
    message: string;
    actions: BarAction[];
  }
  let { tone, message, actions }: Props = $props();
</script>

<div class="bar" class:error={tone === 'error'} class:warning={tone === 'warning'} role={tone === 'info' ? 'status' : 'alert'}>
  <p class="message">{message}</p>
  <div class="actions">
    {#each actions as action (action.label)}
      <button type="button" disabled={action.disabled} title={action.title} onclick={action.run}>{action.label}</button>
    {/each}
  </div>
</div>

<style>
  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    padding: var(--space-3) var(--space-5);
    background: var(--bg-panel);
    border-bottom: 1px solid var(--border-subtle);
    border-left: 3px solid var(--accent);
    color: var(--text-primary);
    font-size: var(--text-base);
    animation: bar-in var(--motion-base) var(--ease-enter);
  }
  .bar.error {
    border-left-color: var(--signal-coral);
  }
  .bar.warning {
    border-left-color: var(--signal-amber);
  }
  .message {
    flex: 1;
    margin: 0;
    min-width: 0;
  }
  .actions {
    display: flex;
    gap: var(--space-2);
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  button {
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    cursor: pointer;
    transition: opacity var(--motion-fast);
  }
  button:hover {
    opacity: 0.8;
  }
  button:active {
    opacity: 0.65;
  }
  @keyframes bar-in {
    from {
      opacity: 0;
    }
  }
</style>

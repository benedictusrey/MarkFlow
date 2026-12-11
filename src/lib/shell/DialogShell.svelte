<script lang="ts">
  // Modal frame: role=dialog, focus trapped, focus restored on close. Esc cancels, Enter confirms.
  import { onMount, type Snippet } from 'svelte';

  interface Props {
    title: string;
    titleId: string;
    oncancel: () => void;
    onconfirm: () => void;
    children: Snippet;
  }
  let { title, titleId, oncancel, onconfirm, children }: Props = $props();

  let box: HTMLDivElement;

  const focusables = () =>
    [...box.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hasAttribute('disabled'));

  onMount(() => {
    const before = document.activeElement as HTMLElement | null;
    // Save is the default button: it is marked and gets the initial focus.
    (box.querySelector<HTMLElement>('[data-default]') ?? focusables()[0])?.focus();
    return () => before?.focus();
  });

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      oncancel();
    } else if (e.key === 'Enter') {
      const target = e.target as HTMLElement;
      // A focused button or checkbox keeps its own Enter/Space behaviour, except that Enter on a
      // checkbox confirms the default action.
      if (target.tagName === 'BUTTON') return;
      e.preventDefault();
      onconfirm();
    } else if (e.key === 'Tab') {
      const items = focusables();
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }
</script>

<div class="backdrop">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div bind:this={box} class="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabindex="-1" {onkeydown}>
    <h2 id={titleId}>{title}</h2>
    {@render children()}
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: grid;
    place-items: center;
    background: rgb(0 0 0 / 0.4);
    animation: fade-in var(--motion-fade) var(--ease-enter);
  }
  .dialog {
    width: min(420px, calc(100vw - var(--space-9)));
    padding: var(--space-6);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-dialog);
    background: var(--bg-elevated);
    color: var(--text-primary);
    box-shadow: var(--shadow-popover);
    animation: dialog-in var(--motion-slow) var(--ease-enter);
  }
  .dialog:focus {
    outline: none;
  }
  h2 {
    margin: 0 0 var(--space-4);
    font-size: var(--text-lg);
    font-weight: 600;
  }
  .dialog :global(p) {
    margin: 0 0 var(--space-6);
    color: var(--text-muted);
  }
  .dialog :global(.buttons) {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-4);
  }
  .dialog :global(.buttons button) {
    padding: var(--space-3) var(--space-6);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-primary);
    font: inherit;
    cursor: pointer;
    transition: opacity var(--motion-fast);
  }
  .dialog :global(.buttons button:hover) {
    opacity: 0.85;
  }
  .dialog :global(.buttons button:active) {
    opacity: 0.7;
  }
  .dialog :global(.buttons button[data-default]) {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--bg-editor);
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
  @keyframes dialog-in {
    from {
      opacity: 0;
      transform: scale(0.98);
    }
  }
</style>

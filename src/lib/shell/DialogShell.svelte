<script lang="ts">
  // Modal frame: role=dialog, focus trapped, focus restored on close. Esc cancels, Enter confirms.
  import { onMount, type Snippet } from 'svelte';
  import { activeEditor } from '../editor/active';
  import { enterModal } from '../state/modal';
  import { takeDialogOpener } from '../state/ui.svelte';

  interface Props {
    title: string;
    titleId: string;
    oncancel: () => void;
    onconfirm: () => void;
    /** A roomy dialog for content such as a diff. */
    wide?: boolean;
    children: Snippet;
  }
  let { title, titleId, oncancel, onconfirm, wide = false, children }: Props = $props();

  let box: HTMLDivElement;

  const focusables = () =>
    [...box.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hasAttribute('disabled'));
  // Save is the default button: it is marked and gets the initial focus.
  const focusDefault = () => (box.querySelector<HTMLElement>('[data-default]') ?? focusables()[0])?.focus();

  onMount(() => {
    // A lazy dialog mounts after the page went inert, so what had the focus is then the body: `openDialog` noted it.
    const active = document.activeElement as HTMLElement | null;
    const asked = takeDialogOpener();
    const usable = (el: HTMLElement | null) => !!el && el !== document.body && el.isConnected && !el.closest('[inert]');
    const before = usable(active) ? active : asked;
    const leave = enterModal();
    focusDefault();

    // The window handler (capture) keeps Esc, Enter and Tab working wherever focus has wandered.
    const onkey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        oncancel();
      } else if (e.key === 'Enter') {
        const target = e.target as HTMLElement;
        // A focused button keeps its own Enter behaviour.
        if (box.contains(target) && target.tagName === 'BUTTON') return;
        e.preventDefault();
        e.stopPropagation();
        onconfirm();
      } else if (e.key === 'Tab') {
        const items = focusables();
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        const at = document.activeElement;
        if (!box.contains(at)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && at === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && at === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    const onfocusout = (e: FocusEvent) => {
      if (!e.relatedTarget) queueMicrotask(() => box && !box.contains(document.activeElement) && focusDefault());
    };
    window.addEventListener('keydown', onkey, true);
    document.addEventListener('focusout', onfocusout);
    return () => {
      window.removeEventListener('keydown', onkey, true);
      document.removeEventListener('focusout', onfocusout);
      leave();
      // The page behind may still be inert for this tick. Where the opener is gone or cannot take the focus, the editor does.
      queueMicrotask(() => {
        if (usable(before)) before!.focus();
        if (!usable(before) || document.activeElement !== before) {
          if (document.activeElement === document.body || !document.activeElement) activeEditor()?.focus();
        }
      });
    };
  });

  // A click on the scrim must not take focus away from the dialog.
  const onbackdropdown = (e: MouseEvent) => {
    if (e.target === e.currentTarget) {
      e.preventDefault();
      focusDefault();
    }
  };
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="backdrop" onmousedown={onbackdropdown}>
  <div bind:this={box} class="dialog" class:wide role="dialog" aria-modal="true" aria-labelledby={titleId} tabindex="-1">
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
    background: var(--scrim);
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
  .dialog.wide {
    width: min(880px, calc(100vw - var(--space-9)));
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
    border: 1px solid var(--border-control);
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
    color: var(--text-on-accent);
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

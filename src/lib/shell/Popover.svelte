<script lang="ts" module>
  /** How long a popover takes to leave: three quarters of the time it took to arrive (0 under reduced motion). */
  export function exitMs(el: Element): number {
    const base = Number.parseFloat(getComputedStyle(el).getPropertyValue('--motion-base'));
    return Number.isFinite(base) ? Math.round(base * 0.75) : 0;
  }
</script>

<script lang="ts">
  // A menu or small panel that opens above its button. It scales in from its anchor and fades, leaves a little
  // quicker, closes on Escape (the focus goes back to the button), on a click elsewhere and when focus moves away.
  import { onMount, type Snippet } from 'svelte';

  interface Props {
    anchor: HTMLElement;
    role: 'menu' | 'dialog';
    label: string;
    onclose: () => void;
    /** Opens above the button (the status bar) or below it (the ribbon). */
    placement?: 'above' | 'below';
    /** `close(false)` leaves without taking the focus back to the button. */
    children: Snippet<[(restoreFocus?: boolean) => void]>;
  }
  let { anchor, role, label, onclose, placement = 'above', children }: Props = $props();

  let el: HTMLDivElement;
  let open = $state(false);
  let gone = false;

  function close(restoreFocus = true) {
    if (gone) return;
    gone = true;
    open = false;
    if (restoreFocus) anchor.focus();
    const ms = exitMs(el);
    if (ms > 0) setTimeout(onclose, ms);
    else onclose();
  }

  const items = () => [...el.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')];

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab') {
      close(false);
      return;
    }
    if (role !== 'menu') return;
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === 'ArrowDown') next = (at + 1) % list.length;
    else if (e.key === 'ArrowUp') next = (at - 1 + list.length) % list.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    else return;
    e.preventDefault();
    list[next]?.focus();
  }

  onMount(() => {
    // Above (or below) the button, its left edge on the button's, kept inside the window.
    const r = anchor.getBoundingClientRect();
    const margin = 8;
    const left = Math.max(margin, Math.min(r.left, window.innerWidth - el.offsetWidth - margin));
    el.style.left = `${left}px`;
    if (placement === 'below') el.style.top = `${r.bottom + 4}px`;
    else el.style.bottom = `${Math.max(margin, window.innerHeight - r.top + 4)}px`;
    (role === 'menu' ? (items()[0] ?? el) : el).focus({ preventScroll: true });
    const frame = requestAnimationFrame(() => (open = true));
    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!el.contains(target) && !anchor.contains(target)) close(false);
    };
    const focusLeft = (e: FocusEvent) => {
      const next = e.relatedTarget as Node | null;
      if (next && !el.contains(next) && !anchor.contains(next)) close(false);
    };
    document.addEventListener('pointerdown', outside, true);
    el.addEventListener('focusout', focusLeft);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', outside, true);
      el.removeEventListener('focusout', focusLeft);
    };
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="popover" class:open class:below={placement === 'below'} {role} aria-label={label} tabindex="-1" bind:this={el} {onkeydown}>
  {@render children(close)}
</div>

<style>
  .popover {
    position: fixed;
    z-index: 50;
    min-inline-size: 168px;
    padding: var(--space-2);
    background: var(--bg-elevated);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-menu);
    box-shadow: var(--shadow-popover);
    color: var(--text-primary);
    font-size: var(--text-base);
    transform-origin: left bottom;
    transform: scale(0.98);
    opacity: 0;
    /* Leaving: a quarter quicker than arriving, on the exit curve. */
    transition:
      transform calc(var(--motion-base) * 0.75) var(--ease-exit),
      opacity calc(var(--motion-fade) * 0.75) var(--ease-exit);
  }
  .popover.below {
    transform-origin: left top;
  }
  .popover.open {
    transform: none;
    opacity: 1;
    transition:
      transform var(--motion-base) var(--ease-enter),
      opacity var(--motion-fade) var(--ease-enter);
  }
  .popover:focus {
    outline: none;
  }
</style>

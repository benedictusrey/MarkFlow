<script lang="ts">
  // Draws the quick-fix menu when something asked for it (quickFix.open). It opens under the element that was
  // clicked (the lightbulb, a Review row's button) or, for Ctrl+., under the caret. The menu is fetched when first used.
  import { untrack } from 'svelte';
  import { activeEditor } from '../editor/active';
  import { closeQuickFix, quickFix } from '../suggest/quickfix.svelte';

  const request = $derived(quickFix.open);
  let proxy: HTMLElement | undefined;
  let anchor = $state<HTMLElement | null>(null);

  $effect(() => {
    const req = request;
    untrack(() => {
      proxy?.remove();
      proxy = undefined;
      if (!req) return;
      if (req.anchor) {
        anchor = req.anchor;
        return;
      }
      proxy = document.createElement('div');
      proxy.setAttribute('aria-hidden', 'true');
      const view = activeEditor()?.view;
      const at = view?.coordsAtPos(view.state.selection.main.head);
      Object.assign(proxy.style, { position: 'fixed', width: '0', height: '0', left: `${at?.left ?? 80}px`, top: `${at?.bottom ?? 80}px` });
      document.body.append(proxy);
      anchor = proxy;
    });
  });

  function leave(): void {
    const keysToEditor = !(request?.anchor instanceof HTMLButtonElement);
    closeQuickFix();
    if (keysToEditor) activeEditor()?.focus();
  }
</script>

{#if request && anchor}
  {#key request}
    {#await import('../suggest/QuickFixMenu.svelte') then m}
      <m.default {anchor} id={request?.id ?? 0} onclose={leave} />
    {/await}
  {/key}
{/if}

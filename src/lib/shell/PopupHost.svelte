<script lang="ts">
  // Draws the panel a command opened (ui.popup) next to the ribbon button that opened it, or under the caret when
  // that button is not on screen (a shortcut, the palette, a folded group). The focus goes back to the editor.
  import { untrack } from 'svelte';
  import { activeEditor } from '../editor/active';
  import { t } from '../i18n/t';
  import { ui, type Popup } from '../state/ui.svelte';
  import Popover from './Popover.svelte';
  import EmojiPopup from './popups/EmojiPopup.svelte';
  import HeadingsPopup from './popups/HeadingsPopup.svelte';
  import LanguagePopup from './popups/LanguagePopup.svelte';
  import QuickPartsPopup from './popups/QuickPartsPopup.svelte';
  import SymbolsPopup from './popups/SymbolsPopup.svelte';
  import ThemesPopup from './popups/ThemesPopup.svelte';
  import TableGridPicker from './ribbon/TableGridPicker.svelte';

  const BUTTON: Record<Popup['kind'], (p: Popup) => string> = {
    table: () => 'insert.table',
    codeLanguage: (p) => (p.forFence ? 'code.language' : 'insert.codeBlock'),
    headings: () => 'insert.linkToHeading',
    symbols: () => 'insert.symbol',
    emoji: () => 'insert.emoji',
    themes: () => 'view.themes',
    quickParts: () => 'insert.quickParts',
  };
  const LABEL: Record<Popup['kind'], string> = {
    table: 'insert.table',
    codeLanguage: 'code.language',
    headings: 'insert.linkToHeading',
    symbols: 'insert.symbol',
    emoji: 'insert.emoji',
    themes: 'view.themes',
    quickParts: 'insert.quickParts',
  };

  const popup = $derived(ui.popup);
  let proxy: HTMLElement | undefined;

  /** The button that opened the panel, or a point at the caret. */
  function anchorFor(p: Popup): HTMLElement {
    const button = document.querySelector<HTMLElement>(`.ribbon [data-cmd="${BUTTON[p.kind](p)}"]`);
    if (button && button.offsetParent !== null) return button;
    proxy?.remove();
    proxy = document.createElement('div');
    proxy.setAttribute('aria-hidden', 'true');
    const view = activeEditor()?.view;
    const at = view?.coordsAtPos(view.state.selection.main.head);
    Object.assign(proxy.style, { position: 'fixed', width: '0', height: '0', left: `${at?.left ?? 80}px`, top: `${at?.bottom ?? 80}px` });
    document.body.append(proxy);
    return proxy;
  }

  // Found when a panel opens and kept until the next one: the panel needs its anchor while it leaves, too.
  let anchor = $state<HTMLElement | null>(null);
  $effect(() => {
    if (popup) anchor = untrack(() => anchorFor(popup));
    else {
      proxy?.remove();
      proxy = undefined;
    }
  });

  function leave() {
    ui.popup = null;
    activeEditor()?.focus();
  }
</script>

{#if popup && anchor}
  {#key popup}
    <Popover {anchor} role="dialog" label={t(LABEL[popup.kind])} placement="below" onclose={leave}>
      {#snippet children(close)}
        {#if popup?.kind === 'table'}
          <TableGridPicker onclose={() => close(false)} />
        {:else if popup?.kind === 'symbols'}
          <SymbolsPopup done={() => close(false)} />
        {:else if popup?.kind === 'emoji'}
          <EmojiPopup done={() => close(false)} />
        {:else if popup?.kind === 'themes'}
          <ThemesPopup done={() => close(false)} />
        {:else if popup?.kind === 'quickParts'}
          <QuickPartsPopup done={() => close(false)} />
        {:else if popup?.kind === 'headings'}
          <HeadingsPopup done={() => close(false)} />
        {:else}
          <LanguagePopup forFence={popup?.forFence === true} done={() => close(false)} />
        {/if}
      {/snippet}
    </Popover>
  {/key}
{/if}

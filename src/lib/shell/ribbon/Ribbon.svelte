<script lang="ts">
  // The ribbon (A5, A6): a File button, the tab strip with its sliding underline, the body of the selected tab,
  // and at the far right the chevron that switches between Classic, Simplified and Auto-hide. Tab definitions
  // name commands; what is on screen is whatever of that is registered.
  import { onMount, tick, untrack } from 'svelte';
  import { execute, get, getContext as commandContext, subscribe } from '../../commands/registry';
  import { activeEditor, subscribeActive } from '../../editor/active';
  import { editorContext, subscribeContext } from '../../editor/context';
  import { t } from '../../i18n/t';
  import { documents } from '../../state/documents.svelte';
  import { settings, type RibbonMode } from '../../state/settings.svelte';
  import { ui } from '../../state/ui.svelte';
  import Icon from '../Icon.svelte';
  import Popover from '../Popover.svelte';
  import KeyTips from './KeyTips.svelte';
  import { bindKeyTips } from './tipsController.svelte';
  import { setRibbonMode } from './mode';
  import { resolveTabs } from './resolve';
  import RibbonPanel from './RibbonPanel.svelte';
  import { ribbon, selectTab, touch } from './state.svelte';
  import { ribbonTabs } from './tabs';
  import Tooltip from './Tooltip.svelte';
  import type { RibbonTabDef } from './types';

  interface Props {
    tabs?: RibbonTabDef[];
  }
  let { tabs = ribbonTabs }: Props = $props();

  const mode = $derived<RibbonMode>(settings.ui.ribbonMode);
  const modes: RibbonMode[] = ['classic', 'simplified', 'autoHide'];

  let root: HTMLDivElement;
  let tablist: HTMLDivElement;
  let chevron: HTMLButtonElement | undefined = $state();
  let modeMenu = $state(false);

  // ---- What the buttons depend on ----------------------------------------------------------------------
  // The registry changing, the editor coming and going, the caret entering a table, the document or the view
  // mode changing: each asks the buttons to look at their commands again. Typing does none of these.

  let context = $state.raw(editorContext());
  onMount(() => {
    const offs = [
      subscribe(() => touch()),
      subscribeActive(() => touch()),
      subscribeContext(() => {
        context = editorContext();
        touch();
      }),
      bindKeyTips(window),
    ];
    return () => offs.forEach((off) => off());
  });
  $effect(() => {
    void ui.mode;
    void ui.split;
    void ui.locked;
    void documents.active.id;
    void settings.ui.ribbonMode;
    // Every button looks at its command again, but after the switch has painted: that is no part of showing the
    // other mode, whose first frame has a budget (the 100 KB Preview switch, 50 ms).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => (timer = setTimeout(() => untrack(touch), 0)));
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  });

  const visible = $derived.by(() => {
    void ribbon.version;
    return resolveTabs(tabs, context);
  });
  const selected = $derived(visible.find((tab) => tab.id === ribbon.tab) ?? visible[0]);

  // A contextual tab that went away while it was selected: the selection settles on the tab that took its place.
  $effect(() => {
    const id = selected?.id;
    if (id && id !== ribbon.tab) untrack(() => (ribbon.tab = id));
  });

  const fileCommand = $derived.by(() => {
    void ribbon.version;
    const cmd = get('backstage.open');
    // A command that is registered but cannot run (enabled says no) leaves the File button dimmed.
    return cmd && (!cmd.enabled || cmd.enabled(commandContext())) ? cmd : undefined;
  });

  // ---- The underline: one bar, moved with a transform ---------------------------------------------------

  let bar = $state({ x: 0, w: 0, ready: false });
  $effect(() => {
    void selected?.id;
    void visible.length;
    untrack(() => {
      const el = tablist?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (!el) return;
      bar = { x: el.offsetLeft, w: el.offsetWidth, ready: true };
    });
  });

  // ---- Tabs ----------------------------------------------------------------------------------------------

  const tabEls = () => [...tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]')];

  function pick(id: string, how: 'pointer' | 'keyboard') {
    if (mode === 'autoHide') ribbon.open = how === 'keyboard' || !(ribbon.open && selected?.id === id);
    selectTab(id, how);
  }

  function ontabkey(e: KeyboardEvent, index: number) {
    const list = tabEls();
    let next = -1;
    if (e.key === 'ArrowRight') next = (index + 1) % list.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + list.length) % list.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (mode === 'autoHide') ribbon.open = true;
      void tick().then(() => root.querySelector<HTMLElement>('[data-keytips="panel"] [tabindex="0"]')?.focus());
      return;
    } else return;
    e.preventDefault();
    list[next]?.focus();
    // Arrow keys switch tabs at once; in Auto-hide the body opens only when asked.
    const id = visible[next]?.id;
    if (id) {
      if (mode === 'autoHide') selectTab(id, 'keyboard');
      else pick(id, 'keyboard');
    }
  }

  // ---- Auto-hide: the body drops down over the document ---------------------------------------------------

  const showBody = $derived(!!selected && (mode !== 'autoHide' || ribbon.open));

  function close(focusTab = false) {
    if (!ribbon.open) return;
    ribbon.open = false;
    if (focusTab) tablist.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }

  $effect(() => {
    if (mode !== 'autoHide' || !ribbon.open) return;
    const outside = (e: PointerEvent) => {
      if (!root.contains(e.target as Node)) close();
    };
    const blurred = () => close();
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', blurred);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', blurred);
    };
  });

  function onbodyclick(e: MouseEvent) {
    // A command was run from the dropped-down body: it goes back up.
    if (mode === 'autoHide' && (e.target as Element).closest('[data-cmd]:not(:disabled)')) queueMicrotask(() => close());
  }

  // Focus going somewhere outside the ribbon puts a dropped-down body away.
  function onfocusout(e: FocusEvent) {
    const next = e.relatedTarget as Node | null;
    if (mode === 'autoHide' && ribbon.open && next && !root.contains(next)) close();
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      if (mode === 'autoHide' && ribbon.open) {
        e.preventDefault();
        close(true);
      } else if (root.querySelector('[data-keytips="panel"]')?.contains(document.activeElement)) {
        e.preventDefault();
        activeEditor()?.focus();
      }
    } else if (e.key === 'ArrowUp' && (e.target as Element).closest('[data-keytips="panel"]') && !(e.target as Element).closest('[role="dialog"], [role="menu"]')) {
      e.preventDefault();
      tablist.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    }
  }
</script>

<div class="ribbon" class:dropped={mode === 'autoHide' && ribbon.open} data-mode={mode} bind:this={root} {onkeydown} {onfocusout} role="presentation">
  <div class="strip" data-keytips="strip">
    <button
      type="button"
      class="file"
      disabled={!fileCommand}
      data-tip
      data-tip-id="tab:file"
      data-tip-kind="cmd"
      data-cmd="backstage.open"
      data-tip-label={t('ribbon.file')}
      data-tip-pref="F"
      aria-haspopup="dialog"
      onclick={() => void execute('backstage.open')}
    >
      {t('ribbon.file')}
    </button>

    <div class="tabs" role="tablist" aria-label={t('ribbon.label')} bind:this={tablist}>
      {#each visible as tab, i (tab.id)}
        {@const on = tab.id === selected?.id}
        <button
          type="button"
          role="tab"
          id="ribbon-tab-{tab.id}"
          class="tab"
          class:contextual={!!tab.contextual}
          aria-selected={on}
          aria-controls={on && showBody ? 'ribbon-panel' : undefined}
          tabindex={on ? 0 : -1}
          data-tab-id={tab.id}
          data-tip
          data-tip-id="tab:{tab.id}"
          data-tip-kind="tab"
          data-tip-label={t(tab.label)}
          data-tip-pref={tab.keyTip}
          onclick={() => pick(tab.id, 'pointer')}
          onkeydown={(e) => ontabkey(e, i)}
        >
          {t(tab.label)}
        </button>
      {/each}
      <span
        class="indicator"
        class:instant={ribbon.instant}
        class:ready={bar.ready}
        style:transform="translateX({bar.x}px) scaleX({bar.w})"
        aria-hidden="true"
      ></span>
    </div>

    <button
      type="button"
      class="chevron"
      aria-haspopup="menu"
      aria-expanded={modeMenu}
      aria-label={t('ribbon.options')}
      bind:this={chevron}
      onclick={() => (modeMenu = !modeMenu)}
    >
      <Icon name={mode === 'autoHide' ? 'chevron-down' : 'chevron-up'} size={14} />
    </button>
  </div>

  {#if showBody && selected}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions, a11y_interactive_supports_focus -->
    <div class="body" class:overlay={mode === 'autoHide'} id="ribbon-panel" role="tabpanel" aria-labelledby="ribbon-tab-{selected.id}" onclick={onbodyclick}>
      {#key `${selected.id}|${mode === 'simplified'}`}
        <RibbonPanel tab={selected} simplified={mode === 'simplified'} />
      {/key}
    </div>
  {/if}

  {#if modeMenu && chevron}
    <Popover anchor={chevron} role="menu" label={t('ribbon.options')} placement="below" onclose={() => (modeMenu = false)}>
      {#snippet children(closeMenu)}
        {#each modes as m (m)}
          <button
            type="button"
            role="menuitemradio"
            class="entry"
            aria-checked={mode === m}
            onclick={() => {
              closeMenu();
              setRibbonMode(m);
            }}
          >
            <span class="tick" aria-hidden="true">{#if mode === m}<Icon name="check" size={14} />{/if}</span>
            <span>{t(`ribbon.mode.${m}`)}</span>
          </button>
        {/each}
      {/snippet}
    </Popover>
  {/if}

  <KeyTips />
  <Tooltip />
</div>

<style>
  .ribbon {
    position: relative;
    z-index: 20;
    flex: none;
    background: var(--bg-chrome);
    border-block-end: 1px solid var(--border-subtle);
    user-select: none;
  }
  /* With Mica behind the window the ribbon lets it show through, as the title bar does. */
  :global(html[data-mica='on']) .ribbon:not(.dropped) {
    background: var(--chrome-translucent);
  }

  .strip {
    display: flex;
    align-items: stretch;
    block-size: 32px;
    padding-inline: var(--space-4);
    gap: var(--space-2);
  }
  .file {
    align-self: center;
    block-size: 26px;
    padding-inline: var(--space-6);
    border: 0;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    color: var(--text-primary);
    font: inherit;
    font-weight: 600;
    cursor: default;
  }
  .file:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .file:active:not(:disabled) {
    background: color-mix(in srgb, var(--accent) 38%, transparent);
  }
  .file:disabled {
    opacity: 0.55;
  }

  .tabs {
    position: relative;
    display: flex;
    align-items: stretch;
    flex: 1;
    min-inline-size: 0;
  }
  .tab {
    margin: 0;
    padding: 0 var(--space-6);
    border: 0;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    cursor: default;
  }
  .tab:hover {
    background: var(--bg-panel);
    color: var(--text-primary);
  }
  .tab[aria-selected='true'] {
    color: var(--text-primary);
  }
  .tab:focus-visible {
    outline-offset: -2px;
  }
  /* A tab that only exists while the caret is in its element: tinted with the accent. */
  .tab.contextual {
    margin-inline-start: var(--space-6);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--accent);
  }
  .tab.contextual:hover {
    background: color-mix(in srgb, var(--accent) 20%, transparent);
    color: var(--accent);
  }
  .indicator {
    position: absolute;
    inset-block-end: 0;
    inset-inline-start: 0;
    inline-size: 1px;
    block-size: 2px;
    background: var(--accent);
    transform-origin: left center;
    opacity: 0;
    will-change: transform;
  }
  .indicator.ready {
    opacity: 1;
    transition: transform var(--motion-base) var(--ease-enter);
  }
  /* Switched from the keyboard: it is already there when the eye looks for it. */
  .indicator.instant {
    transition-duration: var(--motion-instant);
  }

  .chevron {
    align-self: center;
    display: grid;
    place-items: center;
    inline-size: 26px;
    block-size: 26px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    cursor: default;
  }
  .chevron:hover,
  .chevron[aria-expanded='true'] {
    background: var(--bg-panel);
    color: var(--text-primary);
  }
  .chevron:focus-visible {
    outline-offset: -2px;
  }

  .body {
    box-sizing: border-box;
    block-size: calc(3 * var(--ribbon-row) + 19px);
    padding: 2px var(--space-4);
    border-block-start: 1px solid var(--border-subtle);
  }
  :global(.ribbon[data-mode='simplified']) .body {
    block-size: 32px;
    padding-block: 0;
  }
  /* Auto-hide: the body is laid over the document, opaque, and fades down into place. */
  .body.overlay {
    position: absolute;
    inset-inline: 0;
    inset-block-start: 100%;
    background: var(--bg-chrome);
    border-block-end: 1px solid var(--border-subtle);
    box-shadow: var(--shadow-popover);
    animation: drop var(--motion-fade) var(--ease-enter);
  }
  @keyframes drop {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
  }

  .entry {
    display: grid;
    grid-template-columns: 16px 1fr;
    align-items: center;
    gap: var(--space-3);
    inline-size: 100%;
    padding: var(--space-3) var(--space-6) var(--space-3) var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    white-space: nowrap;
    cursor: default;
  }
  .entry:hover,
  .entry:focus-visible {
    background: var(--bg-panel);
  }
  .entry:focus-visible {
    outline-offset: -2px;
  }
  .tick {
    display: grid;
    place-items: center;
    color: var(--accent);
  }
</style>

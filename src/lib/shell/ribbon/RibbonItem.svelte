<script lang="ts">
  // One thing in a group: a command button (large or small), a split button, a dropdown, a gallery or a custom
  // component. The command's title, icon, shortcut and its enabled and checked state come from the registry, so
  // they are the same here as everywhere else. They are looked at again only when `ribbon.version` moves or
  // something the command itself reads changes; typing does neither.
  import { effectiveKeys, formatKeys } from '../../commands/keymap';
  import { execute, get, getContext as commandContext } from '../../commands/registry';
  import { t } from '../../i18n/t';
  import Icon from '../Icon.svelte';
  import Popover from '../Popover.svelte';
  import { componentFor, galleryFor, ribbon } from './state.svelte';
  import { tip } from './tipState.svelte';
  import type { RibbonItemDef } from './types';

  interface Props {
    item: RibbonItemDef;
    /** One row of icons: every button is drawn small. */
    simplified: boolean;
  }
  let { item, simplified }: Props = $props();

  function view(id: string) {
    void ribbon.version;
    const cmd = get(id);
    if (!cmd) return null;
    const ctx = commandContext();
    return {
      title: cmd.title,
      icon: cmd.icon,
      enabled: cmd.enabled ? cmd.enabled(ctx) : true,
      checked: cmd.checked ? cmd.checked(ctx) : undefined,
      keys: formatKeys(effectiveKeys(id), ctx.platform),
    };
  }

  let splitMenu = $state(false);
  let splitArrow: HTMLButtonElement | undefined = $state();
  let dropMenu = $state(false);
  let dropButton: HTMLButtonElement | undefined = $state();
</script>

{#snippet command(id: string, size: 'large' | 'small', pref: string | undefined, label: string | undefined)}
  {@const v = view(id)}
  {#if v}
    {@const text = label ? t(label) : v.title}
    <button
      type="button"
      class="btn {simplified ? 'small' : size}"
      class:checked={v.checked === true}
      data-roving
      data-cmd={id}
      data-tip
      data-tip-id={id}
      data-tip-kind="cmd"
      data-tip-label={text}
      data-tip-pref={pref}
      aria-label={text}
      aria-pressed={v.checked === undefined ? undefined : v.checked}
      disabled={!v.enabled}
      use:tip={{ title: v.title, keys: v.keys }}
      onclick={() => void execute(id)}
    >
      <span class="glyph"><Icon name={v.icon} size={size === 'large' && !simplified ? 24 : 16} /></span>
      <span class="label">{text}</span>
    </button>
  {/if}
{/snippet}

{#snippet menuEntry(id: string, close: (restore?: boolean) => void)}
  {@const v = view(id)}
  {#if v}
    <button
      type="button"
      role={v.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      class="entry"
      data-cmd={id}
      aria-checked={v.checked === undefined ? undefined : v.checked}
      disabled={!v.enabled}
      onclick={() => {
        close();
        void execute(id);
      }}
    >
      <span class="tick" aria-hidden="true">{#if v.checked}<Icon name="check" size={14} />{/if}</span>
      <span>{v.title}</span>
      <span class="hint">{v.keys}</span>
    </button>
  {/if}
{/snippet}

{#if item.kind === 'button'}
  {@render command(item.command, item.size ?? 'small', item.keyTip, item.label)}
{:else if item.kind === 'split'}
  {@const v = view(item.command)}
  {#if v}
    <div class="split {simplified ? 'small' : (item.size ?? 'small')}">
      {@render command(item.command, item.size ?? 'small', item.keyTip, undefined)}
      <button
        type="button"
        class="btn arrow"
        data-roving
        aria-haspopup="menu"
        aria-expanded={splitMenu}
        aria-label={t('ribbon.menuFor', { name: v.title })}
        bind:this={splitArrow}
        onclick={() => (splitMenu = !splitMenu)}
      >
        <Icon name="chevron-down" size={12} />
      </button>
    </div>
    {#if splitMenu && splitArrow}
      <Popover anchor={splitArrow} role="menu" label={v.title} placement="below" onclose={() => (splitMenu = false)}>
        {#snippet children(close)}
          {#each item.menu as id (id)}
            {@render menuEntry(id, close)}
          {/each}
        {/snippet}
      </Popover>
    {/if}
  {/if}
{:else if item.kind === 'dropdown'}
  <button
    type="button"
    class="btn small dropdown"
    data-roving
    data-tip
    data-tip-id="dropdown:{item.label}"
    data-tip-kind="menu"
    data-tip-label={t(item.label)}
    data-tip-pref={item.keyTip}
    aria-haspopup="menu"
    aria-expanded={dropMenu}
    aria-label={t(item.label)}
    use:tip={{ title: t(item.label) }}
    bind:this={dropButton}
    onclick={() => (dropMenu = !dropMenu)}
  >
    <span class="glyph"><Icon name={item.icon} size={16} /></span>
    <span class="label">{t(item.label)}</span>
    <span class="caret"><Icon name="chevron-down" size={12} /></span>
  </button>
  {#if dropMenu && dropButton}
    <Popover anchor={dropButton} role="menu" label={t(item.label)} placement="below" onclose={() => (dropMenu = false)}>
      {#snippet children(close)}
        {#each item.items as id (id)}
          {@render menuEntry(id, close)}
        {/each}
      {/snippet}
    </Popover>
  {/if}
{:else if item.kind === 'gallery'}
  {@const entries = galleryFor(item.source)?.() ?? []}
  {#if entries.length}
    <div class="gallery">
      {#each entries as e (e.id)}
        <button type="button" class="btn small" data-roving data-cmd={e.command} aria-label={e.label} onclick={() => void execute(e.command, e.arg)}>
          <span class="label">{e.label}</span>
        </button>
      {/each}
    </div>
  {/if}
{:else if item.kind === 'custom'}
  {@const Custom = componentFor(item.component)}
  {#if Custom}<Custom />{/if}
{/if}

<style>
  .btn {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0;
    padding: 0 var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    white-space: nowrap;
    cursor: default;
  }
  .btn.small {
    block-size: 16px;
  }
  /* The row is 16 px tall; the target the pointer can hit is 24. */
  .btn.small::after {
    content: '';
    position: absolute;
    inset-block: -4px;
    inset-inline: 0;
  }
  .btn.large {
    grid-row: 1 / span 3;
    flex-direction: column;
    justify-content: flex-start;
    gap: 0;
    block-size: 48px;
    min-inline-size: 44px;
    padding-inline: var(--space-4);
  }
  .glyph {
    display: grid;
    place-items: center;
    flex: none;
  }
  .large .glyph {
    block-size: 32px;
  }
  .label {
    line-height: 16px;
  }
  .btn:hover:not(:disabled) {
    background: var(--bg-panel);
  }
  .btn:active:not(:disabled) {
    background: var(--bg-elevated);
  }
  .btn:focus-visible {
    outline-offset: -2px;
  }
  .btn:disabled {
    opacity: 0.45;
  }
  /* A toggle that is on: tinted with the accent and underlined by it. */
  .btn.checked {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .btn.checked:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent) 26%, transparent);
  }

  .split {
    display: flex;
    align-items: stretch;
  }
  .split.large {
    grid-row: 1 / span 3;
  }
  .btn.arrow {
    padding-inline: var(--space-2);
  }
  .dropdown {
    min-inline-size: 96px;
    justify-content: flex-start;
  }
  .caret {
    margin-inline-start: auto;
    display: grid;
    place-items: center;
    color: var(--text-muted);
  }
  .gallery {
    display: flex;
    gap: var(--space-2);
    grid-row: 1 / span 3;
    align-items: center;
  }

  /* Labels go first when the window narrows, and are never drawn in the one-row mode. */
  :global(.group[data-level='compact']) .small .label,
  :global(.ribbon[data-mode='simplified']) .small .label,
  :global(.group[data-level='compact']) .dropdown .caret {
    display: none;
  }
  :global(.group[data-level='compact']) .dropdown,
  :global(.ribbon[data-mode='simplified']) .dropdown {
    min-inline-size: 0;
  }
  :global(.ribbon[data-mode='simplified']) .btn.small {
    block-size: 28px;
    min-inline-size: 28px;
    justify-content: center;
  }
  /* In a flyout there is room for the names again. */
  :global([data-keytips='flyout']) .small .label {
    display: inline;
  }

  .entry {
    display: grid;
    grid-template-columns: 16px 1fr auto;
    align-items: center;
    gap: var(--space-3);
    inline-size: 100%;
    padding: var(--space-3) var(--space-5) var(--space-3) var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    white-space: nowrap;
    cursor: default;
  }
  .entry:hover:not(:disabled),
  .entry:focus-visible {
    background: var(--bg-panel);
  }
  .entry:focus-visible {
    outline-offset: -2px;
  }
  .entry:disabled {
    color: var(--text-muted);
    opacity: 0.6;
  }
  .tick {
    display: grid;
    place-items: center;
    color: var(--accent);
  }
  .hint {
    color: var(--text-muted);
  }
</style>

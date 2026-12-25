<script lang="ts">
  // The sidebar's contents: a small switcher (Explorer, Outline, Search) over one panel at a time. Each panel
  // is fetched when it is first shown.
  import { activeEditor } from '../../editor/active';
  import { t } from '../../i18n/t';
  import { settings, type SidebarPanel } from '../../state/settings.svelte';
  import { showPanel } from '../../state/sidebar.svelte';
  import { untrack } from 'svelte';
  import Icon from '../Icon.svelte';
  import { loadPanel, panelOf } from './panels.svelte';

  const panels: Array<{ id: SidebarPanel; label: string; icon: string }> = [
    { id: 'explorer', label: 'view.explorer', icon: 'folder-tree' },
    { id: 'outline', label: 'view.outline', icon: 'list-tree' },
    { id: 'search', label: 'search.folder', icon: 'search' },
    { id: 'review', label: 'review.panel', icon: 'lightbulb' },
    { id: 'assist', label: 'assist.panel', icon: 'message-circle-question' },
  ];
  const panel = $derived(settings.ui.sidebar.panel);
  // The panel that is up stays until the next one is here.
  let Panel = $state.raw(panelOf(untrack(() => panel)));
  $effect(() => {
    const id = panel;
    const next = panelOf(id);
    if (next) Panel = next;
    else void loadPanel(id);
  });

  function onswitchkey(e: KeyboardEvent, i: number): void {
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? panels.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    const to = panels[(next + panels.length) % panels.length]!;
    showPanel(to.id, false);
    queueMicrotask(() => document.getElementById(`sb-tab-${to.id}`)?.focus());
  }

  // Esc anywhere in the sidebar gives the keys back to the writing.
  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      activeEditor()?.focus();
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="sidebar" {onkeydown}>
  <div class="switch" role="tablist" aria-label={t('sidebar.label')}>
    {#each panels as p, i (p.id)}
      <button
        type="button"
        role="tab"
        id="sb-tab-{p.id}"
        aria-selected={panel === p.id}
        aria-controls="sb-panel"
        aria-label={t(p.label)}
        title={t(p.label)}
        tabindex={panel === p.id ? 0 : -1}
        onclick={() => showPanel(p.id, false)}
        onkeydown={(e) => onswitchkey(e, i)}
      ><Icon name={p.icon} /></button>
    {/each}
  </div>
  <div class="panel" id="sb-panel" role="tabpanel" aria-labelledby="sb-tab-{panel}">
    {#if Panel}<Panel />{/if}
  </div>
</div>

<style>
  .sidebar {
    display: flex;
    flex-direction: column;
    block-size: 100%;
    min-block-size: 0;
  }
  .switch {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-3) var(--space-4);
    border-block-end: 1px solid var(--border-subtle);
  }
  .switch button {
    display: grid;
    place-items: center;
    inline-size: 32px;
    block-size: 28px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    cursor: default;
  }
  .switch button:hover {
    background: var(--bg-elevated);
    color: var(--text-primary);
  }
  .switch button[aria-selected='true'] {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    color: var(--text-primary);
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .switch button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .panel {
    flex: 1;
    min-block-size: 0;
    overflow: hidden;
  }
</style>

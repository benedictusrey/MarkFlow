<script lang="ts">
  import { onMount } from 'svelte';
  import { notify } from '../../../commands/builtin/util';
  import { t } from '../../../i18n/t';
  import { diffLines, historyList, historyRead, type DiffLine, type HistoryDoc, type HistoryEntry } from '../../../ipc/api';
  import { documents } from '../../../state/documents.svelte';
  import DiffView from '../../DiffView.svelte';
  import Save from '@lucide/svelte/icons/save';
  import Action from '../parts/Action.svelte';
  import DocCard from '../parts/DocCard.svelte';
  import { closeBackstage } from '../backstageState.svelte';
  import { formatSize, formatTime } from '../format';

  const path = documents.active.path;
  let entries = $state<HistoryEntry[]>([]);
  let loaded = $state(false);
  let chosen = $state<HistoryDoc | null>(null);
  let lines = $state<DiffLine[]>([]);
  let failed = $state(false);

  onMount(() => {
    if (!path) return;
    void historyList(path).then(
      (list) => {
        entries = list;
        loaded = true;
      },
      () => {
        failed = true;
        loaded = true;
      },
    );
  });

  async function choose(entry: HistoryEntry) {
    failed = false;
    try {
      documents.beforeRead?.();
      const snap = await historyRead(entry.id);
      lines = await diffLines(snap.text, documents.active.text);
      chosen = snap;
    } catch {
      failed = true;
    }
  }

  /** The saved text comes back as one change in the editor, so one Undo takes it away; nothing is written to disk. */
  function restore() {
    if (!chosen) return;
    documents.beforeRead?.();
    documents.setText(documents.active.id, chosen.text);
    notify(t('history.restored', { time: formatTime(chosen.savedAt) }));
    closeBackstage();
  }
</script>

<div class="page">
  {#if !path}
    <div class="bs-two">
      <div class="bs-group">
        <p class="bs-note blank">{t('history.unsaved')}</p>
        <Action primary icon={Save} label={t('file.saveAs')} hint={t('save.saveAsHint')} onclick={() => void documents.saveAs(documents.active.id)} />
      </div>
      <DocCard />
    </div>
  {:else if loaded && entries.length === 0 && !failed}
    <div class="bs-two">
      <div class="bs-group"><p class="bs-note blank">{t('history.empty')}</p></div>
      <DocCard />
    </div>
  {:else}
    <div class="split">
      <ul class="bs-group versions" aria-label={t('history.list')}>
        {#each entries as e (e.id)}
          <li>
            <button type="button" aria-pressed={chosen?.id === e.id} onclick={() => void choose(e)}>
              <span>{formatTime(e.savedAt)}</span>
              <span class="size">{formatSize(e.size)}</span>
            </button>
          </li>
        {/each}
      </ul>
      <div class="detail">
        {#if chosen}
          <p class="bs-note">{t('history.diffNote')}</p>
          <DiffView {lines} label={t('history.diffLabel')} />
          <div class="buttons">
            <button type="button" class="primary" onclick={restore}>{t('history.restore')}</button>
          </div>
        {:else}
          <p class="bs-note">{t('history.pick')}</p>
        {/if}
      </div>
    </div>
  {/if}
  {#if failed}<p class="problem" role="alert">{t('history.failed')}</p>{/if}
</div>

<style>
  .blank {
    padding: var(--space-6);
  }
  .problem {
    margin: 0;
    color: var(--signal-coral-ink);
  }
  .split {
    display: grid;
    grid-template-columns: 232px minmax(0, 1fr);
    gap: var(--space-9);
    align-items: start;
  }
  .versions {
    max-block-size: calc(100vh - 200px);
    overflow-y: auto;
  }
  .versions button {
    display: grid;
    inline-size: 100%;
    padding: var(--space-4) var(--space-6);
    border: 0;
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
    font-variant-numeric: tabular-nums;
  }
  .versions button:hover {
    background: var(--bg-elevated);
  }
  .versions button[aria-pressed='true'] {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    font-weight: 600;
  }
  .versions button:focus-visible,
  .buttons button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .size {
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-weight: 400;
  }
  .detail {
    display: grid;
    gap: var(--space-6);
  }
  .primary {
    block-size: 36px;
    padding: 0 var(--space-7);
    border: 1px solid var(--accent);
    border-radius: var(--radius-control);
    background: var(--accent);
    color: var(--text-on-accent);
    font: inherit;
    font-weight: 600;
    cursor: default;
  }
  .primary:hover {
    background: color-mix(in srgb, var(--accent) 88%, var(--text-primary));
  }
  .primary:active {
    opacity: 0.85;
  }
</style>

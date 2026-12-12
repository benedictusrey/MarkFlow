<script lang="ts">
  import { onMount } from 'svelte';
  import { notify } from '../../../commands/builtin/util';
  import { t } from '../../../i18n/t';
  import { diffLines, historyList, historyRead, type DiffLine, type HistoryDoc, type HistoryEntry } from '../../../ipc/api';
  import { documents } from '../../../state/documents.svelte';
  import DiffView from '../../DiffView.svelte';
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
    <p class="note">{t('history.unsaved')}</p>
  {:else if loaded && entries.length === 0 && !failed}
    <p class="note">{t('history.empty')}</p>
  {:else}
    <div class="split">
      <ul class="versions" aria-label={t('history.list')}>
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
          <p class="note">{t('history.diffNote')}</p>
          <DiffView {lines} label={t('history.diffLabel')} />
          <div class="buttons">
            <button type="button" class="primary" onclick={restore}>{t('history.restore')}</button>
          </div>
        {:else}
          <p class="note">{t('history.pick')}</p>
        {/if}
      </div>
    </div>
  {/if}
  {#if failed}<p class="problem" role="alert">{t('history.failed')}</p>{/if}
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-4);
    max-inline-size: 960px;
  }
  .note {
    margin: 0 0 var(--space-4);
    color: var(--text-muted);
  }
  .problem {
    margin: 0;
    color: var(--signal-coral-ink);
  }
  .split {
    display: grid;
    grid-template-columns: minmax(180px, 240px) 1fr;
    gap: var(--space-8);
    align-items: start;
  }
  .versions {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    max-block-size: 60vh;
    overflow-y: auto;
    list-style: none;
  }
  .versions button {
    display: grid;
    inline-size: 100%;
    padding: var(--space-3) var(--space-5);
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .versions button:hover {
    background: var(--bg-panel);
  }
  .versions button[aria-pressed='true'] {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  .versions button:focus-visible,
  .buttons button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .size {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
  }
  .primary {
    padding: var(--space-3) var(--space-6);
    border: 1px solid var(--accent);
    border-radius: var(--radius-control);
    background: var(--accent);
    color: var(--text-on-accent);
    font: inherit;
    cursor: default;
  }
  .primary:hover {
    opacity: 0.9;
  }
</style>

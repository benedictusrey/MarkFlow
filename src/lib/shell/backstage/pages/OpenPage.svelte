<script lang="ts">
  import { onMount } from 'svelte';
  import { displayKeys, formatKeys } from '../../../commands/keymap';
  import { getContext } from '../../../commands/registry';
  import { t } from '../../../i18n/t';
  import { recentList, recentPin, recentRemove, type Recent } from '../../../ipc/api';
  import { basename, documents } from '../../../state/documents.svelte';
  import { openFolderAt, pickFolder } from '../../../state/workspace.svelte';
  import FileText from '@lucide/svelte/icons/file-text';
  import Folder from '@lucide/svelte/icons/folder';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Pin from '@lucide/svelte/icons/pin';
  import X from '@lucide/svelte/icons/x';
  import Action from '../parts/Action.svelte';
  import { closeBackstage } from '../backstageState.svelte';
  import { folderOf, formatWhen } from '../format';

  let recent = $state<Recent>({ files: [], folders: [] });
  let loaded = $state(false);
  let query = $state('');

  async function load() {
    try {
      recent = await recentList();
    } catch {
      recent = { files: [], folders: [] };
    }
    loaded = true;
  }
  onMount(() => void load());

  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return q ? recent.files.filter((f) => f.path.toLowerCase().includes(q)) : recent.files;
  });

  async function openFile() {
    if (await documents.open()) closeBackstage();
  }
  async function openRecent(path: string) {
    if (await documents.open(path)) closeBackstage();
    else await load();
  }
  async function openFolder() {
    if (await pickFolder()) closeBackstage();
  }
  async function openRecentFolder(path: string) {
    if (await openFolderAt(path)) closeBackstage();
    else await load();
  }
  async function pin(path: string, pinned: boolean) {
    await recentPin(path, pinned).catch(() => {});
    await load();
  }
  async function remove(path: string) {
    await recentRemove(path).catch(() => {});
    await load();
  }
</script>

<div class="page">
  <div class="bs-group">
    <Action primary icon={FileText} label={t('file.open')} hint={t('open.fileHint')} keys={formatKeys(displayKeys('file.open'), getContext().platform)} onclick={() => void openFile()} />
    <Action icon={FolderOpen} label={t('file.openFolder')} hint={t('open.folderHint')} keys={formatKeys(displayKeys('file.openFolder'), getContext().platform)} onclick={() => void openFolder()} />
  </div>

  <div class="head">
    <h3>{t('open.recent')}</h3>
    {#if recent.files.length}<input type="search" class="filter" aria-label={t('open.filter')} placeholder={t('open.filter')} bind:value={query} />{/if}
  </div>
  {#if shown.length}
    <ul class="bs-group" aria-label={t('open.recent')}>
      {#each shown as f (f.path)}
        <li class="row" class:missing={!f.exists}>
          <button type="button" class="file" onclick={() => void openRecent(f.path)}>
            <span class="text">
              <span class="name">{basename(f.path)}{#if f.pinned}<span class="tag">{t('open.pinned')}</span>{/if}{#if !f.exists}<span class="tag">{t('open.missing')}</span>{/if}</span>
              <span class="where" title={f.path}>{folderOf(f.path)}</span>
            </span>
            <span class="when">{formatWhen(f.lastOpened)}</span>
          </button>
          <button type="button" class="tool" class:on={f.pinned} aria-pressed={f.pinned} aria-label={t(f.pinned ? 'open.unpin' : 'open.pin', { name: basename(f.path) })} title={t(f.pinned ? 'open.unpinShort' : 'open.pinShort')} onclick={() => void pin(f.path, !f.pinned)}>
            <Pin size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button type="button" class="tool" aria-label={t('open.remove', { name: basename(f.path) })} title={t('open.removeShort')} onclick={() => void remove(f.path)}>
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </li>
      {/each}
    </ul>
  {:else if loaded}
    <p class="bs-note">{query.trim() ? t('open.noMatch') : t('open.recentEmpty')}</p>
  {/if}

  <h3>{t('open.folders')}</h3>
  {#if recent.folders.length}
    <ul class="bs-group" aria-label={t('open.folders')}>
      {#each recent.folders as f (f.path)}
        <li class="row" class:missing={!f.exists}>
          <button type="button" class="file" onclick={() => void openRecentFolder(f.path)}>
            <Folder size={18} strokeWidth={1.5} aria-hidden="true" />
            <span class="name">{f.path}{#if !f.exists}<span class="tag">{t('open.missing')}</span>{/if}</span>
          </button>
        </li>
      {/each}
    </ul>
  {:else if loaded}
    <p class="bs-note">{t('open.foldersEmpty')}</p>
  {/if}
</div>

<style>
  .page {
    max-inline-size: 800px;
  }
  .head {
    display: flex;
    align-items: end;
    justify-content: space-between;
    gap: var(--space-6);
    margin: var(--space-9) 0 var(--space-4);
  }
  .head h3 {
    margin: 0;
  }
  .filter {
    inline-size: 260px;
    min-inline-size: 0;
    block-size: 32px;
    padding: 0 var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  .filter::placeholder {
    color: var(--text-muted);
  }
  .filter:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .row:hover {
    background: var(--bg-elevated);
  }
  .file {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-5);
    min-inline-size: 0;
    min-block-size: 40px;
    padding: var(--space-4) var(--space-4) var(--space-4) var(--space-6);
    border: 0;
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .file > :global(svg) {
    flex: none;
    color: var(--text-muted);
  }
  .text {
    display: grid;
    flex: 1;
    min-inline-size: 0;
  }
  .missing .file {
    color: var(--text-muted);
  }
  .name,
  .where {
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .where,
  .when,
  .tag {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .when {
    flex: none;
    font-variant-numeric: tabular-nums;
  }
  .tag {
    margin-inline-start: var(--space-4);
  }
  .tool {
    display: grid;
    place-items: center;
    flex: none;
    inline-size: 32px;
    block-size: 32px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    cursor: default;
  }
  .tool:last-child {
    margin-inline-end: var(--space-4);
  }
  .tool:hover {
    background: var(--bg-editor);
    color: var(--text-primary);
  }
  .tool:active {
    opacity: 0.7;
  }
  .tool.on {
    color: var(--accent);
  }
  .tool.on :global(svg) {
    fill: currentColor;
  }
  .file:focus-visible,
  .tool:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
</style>

<script lang="ts">
  import { onMount } from 'svelte';
  import { displayKeys, formatKeys } from '../../../commands/keymap';
  import { getContext } from '../../../commands/registry';
  import { t } from '../../../i18n/t';
  import { recentList, recentPin, recentRemove, type Recent } from '../../../ipc/api';
  import { basename, documents } from '../../../state/documents.svelte';
  import { openFolderAt, pickFolder } from '../../../state/workspace.svelte';
  import Action from '../parts/Action.svelte';
  import { closeBackstage } from '../backstageState.svelte';
  import { folderOf } from '../format';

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
  <Action label={t('file.open')} hint={t('open.fileHint')} keys={formatKeys(displayKeys('file.open'), getContext().platform)} onclick={() => void openFile()} />
  <Action label={t('file.openFolder')} hint={t('open.folderHint')} keys={formatKeys(displayKeys('file.openFolder'), getContext().platform)} onclick={() => void openFolder()} />

  <h3>{t('open.recent')}</h3>
  <input type="search" class="filter" aria-label={t('open.filter')} placeholder={t('open.filter')} bind:value={query} />
  {#if shown.length}
    <ul class="recent" aria-label={t('open.recent')}>
      {#each shown as f (f.path)}
        <li class:missing={!f.exists}>
          <button type="button" class="file" onclick={() => void openRecent(f.path)}>
            <span class="name">{basename(f.path)}{#if f.pinned}<span class="tag">{t('open.pinned')}</span>{/if}{#if !f.exists}<span class="tag">{t('open.missing')}</span>{/if}</span>
            <span class="where">{folderOf(f.path)}</span>
          </button>
          <button type="button" class="small" aria-pressed={f.pinned} aria-label={t(f.pinned ? 'open.unpin' : 'open.pin', { name: basename(f.path) })} onclick={() => void pin(f.path, !f.pinned)}>
            {f.pinned ? t('open.unpinShort') : t('open.pinShort')}
          </button>
          <button type="button" class="small" aria-label={t('open.remove', { name: basename(f.path) })} onclick={() => void remove(f.path)}>{t('open.removeShort')}</button>
        </li>
      {/each}
    </ul>
  {:else if loaded}
    <p class="note">{query.trim() ? t('open.noMatch') : t('open.recentEmpty')}</p>
  {/if}

  <h3>{t('open.folders')}</h3>
  {#if recent.folders.length}
    <ul class="folders" aria-label={t('open.folders')}>
      {#each recent.folders as f (f.path)}
        <li class:missing={!f.exists}>
          <button type="button" class="file" onclick={() => void openRecentFolder(f.path)}>
            <span class="name">{f.path}{#if !f.exists}<span class="tag">{t('open.missing')}</span>{/if}</span>
          </button>
        </li>
      {/each}
    </ul>
  {:else if loaded}
    <p class="note">{t('open.foldersEmpty')}</p>
  {/if}
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-3);
    max-inline-size: 720px;
  }
  h3 {
    margin: var(--space-6) 0 var(--space-2);
    padding-inline: var(--space-5);
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .filter {
    margin-inline: var(--space-5);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  .filter:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .recent,
  .folders {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .recent li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    /* The Pin and Remove buttons end on the filter field's edge (and the shortcut hints of the actions above). */
    padding-inline-end: var(--space-5);
    border-radius: var(--radius-control);
  }
  .recent li:hover {
    background: var(--bg-panel);
  }
  .file {
    display: grid;
    flex: 1;
    min-inline-size: 0;
    padding: var(--space-3) var(--space-5);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .missing .file {
    color: var(--text-muted);
  }
  .name,
  .where {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .where {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .tag {
    margin-inline-start: var(--space-4);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .small {
    flex: none;
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    cursor: default;
  }
  .small[aria-pressed='true'] {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 16%, var(--bg-elevated));
  }
  .small:hover {
    border-color: var(--accent);
  }
  .file:focus-visible,
  .small:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .folders li {
    border-radius: var(--radius-control);
  }
  .folders li:hover {
    background: var(--bg-panel);
  }
  .note {
    margin: 0;
    padding-inline: var(--space-5);
    color: var(--text-muted);
  }
</style>

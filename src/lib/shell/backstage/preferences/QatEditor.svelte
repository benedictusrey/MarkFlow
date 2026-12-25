<script lang="ts">
  // The Quick Access Toolbar: the commands on the title bar, in order. Add from a searchable list, move, remove.
  import { all, get, subscribe } from '../../../commands/registry';
  import { t } from '../../../i18n/t';
  import { settings, update } from '../../../state/settings.svelte';
  import Icon from '../../Icon.svelte';

  let query = $state('');
  let version = $state(0);
  $effect(() => subscribe(() => version++));

  const titleOf = (id: string) => get(id)?.title ?? id;
  const current = $derived(settings.ui.qat);
  const candidates = $derived.by(() => {
    void version;
    const q = query.trim().toLowerCase();
    return all()
      .filter((c) => !current.includes(c.id) && (!q || c.title.toLowerCase().includes(q)))
      .sort((a, b) => a.title.localeCompare(b.title))
      .slice(0, 40);
  });

  const write = (qat: string[]) => void update({ ui: { qat } });
  function move(i: number, by: -1 | 1) {
    const next = [...current];
    const j = i + by;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    write(next);
  }
</script>

<section aria-labelledby="qat-title">
  <h3 id="qat-title">{t('prefs.qat')}</h3>
  <p class="hint">{t('prefs.qatHint')}</p>
  {#if current.length}
    <ol class="bs-group list" aria-label={t('prefs.qat')}>
      {#each current as id, i (id)}
        <li>
          <span class="title">{titleOf(id)}</span>
          <button type="button" aria-label={t('prefs.qatUp', { name: titleOf(id) })} disabled={i === 0} class="small" title={t('prefs.up')} onclick={() => move(i, -1)}><Icon name="chevron-up" /></button>
          <button type="button" aria-label={t('prefs.qatDown', { name: titleOf(id) })} disabled={i === current.length - 1} class="small" title={t('prefs.down')} onclick={() => move(i, 1)}><Icon name="chevron-down" /></button>
          <button type="button" aria-label={t('prefs.qatRemove', { name: titleOf(id) })} onclick={() => write(current.filter((x) => x !== id))} class="small" title={t('prefs.remove')}><Icon name="x" /></button>
        </li>
      {/each}
    </ol>
  {:else}
    <p class="hint">{t('prefs.qatEmpty')}</p>
  {/if}

  <input type="search" aria-label={t('prefs.qatSearch')} placeholder={t('prefs.qatSearch')} bind:value={query} />
  <ul class="bs-group list" aria-label={t('prefs.qatAvailable')}>
    {#each candidates as c (c.id)}
      <li>
        <span class="title">{c.title}</span>
        <button type="button" aria-label={t('prefs.qatAdd', { name: c.title })} onclick={() => write([...current, c.id])}>{t('prefs.add')}</button>
      </li>
    {/each}
  </ul>
</section>

<style>
  section {
    display: grid;
    gap: var(--space-4);
    margin-block-start: var(--space-9);
  }
  section h3 {
    margin: 0;
    font-size: var(--text-md);
  }
  .hint {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .list {
    max-block-size: 232px;
    overflow-y: auto;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 40px;
    padding-inline: var(--space-6) var(--space-4);
  }
  li:hover {
    background: var(--bg-elevated);
  }
  .title {
    flex: 1;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  button {
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    cursor: default;
  }
  .small {
    display: grid;
    place-items: center;
    inline-size: 28px;
    block-size: 28px;
    padding: 0;
    border-color: transparent;
    background: transparent;
    color: var(--text-muted);
  }
  button:hover:not(:disabled) {
    border-color: var(--accent);
  }
  button:disabled {
    background: transparent;
    color: var(--text-muted);
    opacity: 0.6;
  }
  button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  input {
    block-size: 32px;
    padding: 0 var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
</style>

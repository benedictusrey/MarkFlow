<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { t } from '../../../i18n/t';
  import { docInfo, type FileInfo } from '../../../ipc/api';
  import { documents } from '../../../state/documents.svelte';
  import { encodingLabel } from '../../encodings';
  import { docStats, readingTime } from '../../stats';
  import { formatSize, formatTime } from '../format';
  import { KEY_NAME, parseFrontMatter, writeFrontMatter, type FmRow } from '../frontMatter';

  const doc = $derived(documents.active);

  let info = $state<FileInfo | null>(null);
  onMount(() => {
    const path = documents.active.path;
    if (path) void docInfo(path).then((i) => (info = i), () => (info = null));
  });

  const stats = $derived(docStats(doc.text));
  const reading = $derived.by(() => {
    const r = readingTime(stats.words);
    return r.kind === 'none' ? t('stats.readingNone') : r.kind === 'under' ? t('stats.readingUnder') : t('stats.readingMinutes', { n: r.minutes });
  });
  const size = $derived(info ? info.size : new TextEncoder().encode(doc.text).length);
  const dash = '—';

  // ---- Front matter ----------------------------------------------------------------------------------

  const model = $derived(parseFrontMatter(doc.text));
  let newKey = $state('');
  let newValue = $state('');
  let problem = $state('');

  const textOf = (id: string): string => documents.list.find((d) => d.id === id)?.text ?? '';

  /** The document's text is written through the editor, so it is one step in the undo history. */
  function apply(id: string, rows: FmRow[]) {
    if (!documents.list.some((d) => d.id === id)) return;
    // The editor hands over typing for the document it shows; another document has nothing waiting there.
    if (id === documents.active.id) documents.beforeRead?.();
    documents.setText(id, writeFrontMatter(textOf(id), rows));
  }
  const rowsOf = (id: string): FmRow[] => {
    const m = parseFrontMatter(textOf(id));
    return m.kind === 'rows' ? m.rows.map((r) => ({ ...r })) : [];
  };

  // A value being typed is written after a short pause, and at once on Esc or when the page goes away, so no edit is lost.
  // It goes to the document it was typed in, even if another one is active by then.
  let pending: { id: string; key: string; value: string } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function flush() {
    clearTimeout(timer);
    const p = pending;
    pending = null;
    if (!p) return;
    const rows = rowsOf(p.id);
    const row = rows.find((r) => !r.fixed && r.key === p.key);
    if (!row || row.value === p.value) return;
    row.value = p.value;
    apply(p.id, rows);
  }
  function typing(key: string, value: string) {
    if (pending && pending.id !== documents.active.id) flush();
    pending = { id: documents.active.id, key, value };
    clearTimeout(timer);
    timer = setTimeout(flush, 400);
  }
  onDestroy(flush);
  function remove(index: number) {
    flush();
    const id = documents.active.id;
    const rows = rowsOf(id);
    rows.splice(index, 1);
    apply(id, rows);
  }
  function add(e: SubmitEvent) {
    e.preventDefault();
    const key = newKey.trim();
    const id = documents.active.id;
    const rows = rowsOf(id);
    if (!KEY_NAME.test(key)) problem = t('props.keyInvalid');
    else if (rows.some((r) => !r.fixed && r.key === key)) problem = t('props.keyExists', { key });
    else {
      problem = '';
      apply(id, [...rows, { key, value: newValue.trim() }]);
      newKey = '';
      newValue = '';
    }
  }
</script>

<div class="page">
  <dl class="facts">
    <dt>{t('props.name')}</dt><dd>{doc.name}</dd>
    <dt>{t('props.location')}</dt><dd>{doc.path ?? t('props.notSaved')}</dd>
    <dt>{t('props.size')}</dt><dd>{formatSize(size)}</dd>
    <dt>{t('props.created')}</dt><dd>{info?.created ? formatTime(info.created) : dash}</dd>
    <dt>{t('props.modified')}</dt><dd>{info?.modified ? formatTime(info.modified) : dash}</dd>
    <dt>{t('props.encoding')}</dt><dd>{encodingLabel(doc.encoding, doc.bom)}</dd>
    <dt>{t('props.lineEndings')}</dt><dd>{t(`eol.${doc.eol}`)}</dd>
    <dt>{t('stats.words')}</dt><dd>{stats.words}</dd>
    <dt>{t('stats.characters')}</dt><dd>{stats.characters}</dd>
    <dt>{t('stats.reading')}</dt><dd>{reading}</dd>
  </dl>

  <h3>{t('props.frontMatter')}</h3>
  {#if model.kind === 'raw'}
    <p class="note">{model.why === 'toml' ? t('props.rawToml') : t('props.rawNested')}</p>
    <pre class="raw" aria-label={t('props.frontMatter')}>{model.raw}</pre>
  {:else}
    {#if model.kind === 'none'}<p class="note">{t('props.noFrontMatter')}</p>{/if}
    {#if model.kind === 'rows' && model.rows.some((r) => !r.fixed)}
      <ul class="rows" aria-label={t('props.frontMatter')}>
        {#each model.rows as row, i (i)}
          {#if !row.fixed}
          <li>
            <span class="key">{row.key}</span>
            <input type="text" aria-label={t('props.valueOf', { key: row.key })} value={row.value} oninput={(e) => typing(row.key, e.currentTarget.value)} onchange={flush} onkeydown={(e) => e.key === 'Escape' && flush()} />
            <button type="button" aria-label={t('props.remove', { key: row.key })} onclick={() => remove(i)}>{t('props.removeShort')}</button>
          </li>
          {/if}
        {/each}
      </ul>
    {/if}
    <form class="add" onsubmit={add}>
      <input type="text" aria-label={t('props.newKey')} placeholder={t('props.newKey')} bind:value={newKey} />
      <input type="text" aria-label={t('props.newValue')} placeholder={t('props.newValue')} bind:value={newValue} />
      <button type="submit" disabled={newKey.trim() === ''}>{t('props.add')}</button>
    </form>
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  {/if}
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-4);
    max-inline-size: 720px;
  }
  .facts {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-2) var(--space-8);
    margin: 0;
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  h3 {
    margin: var(--space-6) 0 0;
    font-size: var(--text-md);
  }
  .note,
  .problem {
    margin: 0;
    color: var(--text-muted);
  }
  .problem {
    color: var(--signal-coral-ink);
  }
  .raw {
    margin: 0;
    padding: var(--space-4) var(--space-5);
    overflow: auto;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
  }
  .rows {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .rows li {
    display: grid;
    grid-template-columns: 140px 1fr auto;
    align-items: center;
    gap: var(--space-4);
  }
  .key {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
  }
  .add {
    display: grid;
    grid-template-columns: 140px 1fr auto;
    gap: var(--space-4);
  }
  input {
    min-inline-size: 0;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  input:focus-visible,
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  button {
    padding: var(--space-3) var(--space-5);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    cursor: default;
  }
  button:hover:not(:disabled) {
    border-color: var(--accent);
  }
  button:disabled {
    opacity: 0.5;
  }
</style>

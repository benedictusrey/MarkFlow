<script lang="ts">
  // Every command, with its shortcut in the platform's words, searchable.
  import { displayKeys, formatKeys } from '../../commands/keymap';
  import { all, execute, getContext } from '../../commands/registry';
  import { t } from '../../i18n/t';
  import DialogShell from '../DialogShell.svelte';

  interface Props {
    onclose: () => void;
  }
  let { onclose }: Props = $props();

  let query = $state('');
  const platform = getContext().platform;
  const rows = all()
    .map((c) => ({ id: c.id, title: c.title, keys: formatKeys(displayKeys(c.id), platform) }))
    .sort((a, b) => a.title.localeCompare(b.title));
  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return q ? rows.filter((r) => r.title.toLowerCase().includes(q) || r.keys.toLowerCase().includes(q)) : rows;
  });

  /** Print is a command like the others: the list steps aside for the Print page. */
  const print = $derived(all().find((c) => c.id === 'file.print'));
  const canPrint = $derived(print ? (print.enabled ? print.enabled(getContext()) : true) : false);
</script>

<DialogShell title={t('help.shortcuts')} titleId="shortcuts-title" wide oncancel={onclose} onconfirm={() => {}}>
  <input type="search" data-default aria-label={t('help.search')} placeholder={t('help.search')} bind:value={query} />
  <div class="scroll">
    <table>
      <thead>
        <tr><th scope="col">{t('help.command')}</th><th scope="col">{t('help.shortcut')}</th></tr>
      </thead>
      <tbody>
        {#each shown as r (r.id)}
          <tr><td>{r.title}</td><td class="keys">{r.keys}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">{t('help.imeNote')}</p>
  <div class="buttons">
    <button type="button" disabled={!canPrint} title={canPrint ? undefined : t('common.notAvailableYet')} onclick={() => {
        onclose();
        void execute('file.print');
      }}>{t('file.print')}</button>
    <button type="button" onclick={onclose}>{t('dialog.close')}</button>
  </div>
</DialogShell>

<style>
  input {
    inline-size: 100%;
    box-sizing: border-box;
    margin-block-end: var(--space-4);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .scroll {
    max-block-size: 50vh;
    overflow-y: auto;
    margin-block-end: var(--space-5);
  }
  table {
    inline-size: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    padding: var(--space-2) var(--space-4);
    text-align: start;
    border-bottom: 1px solid var(--border-subtle);
  }
  th {
    position: sticky;
    top: 0;
    background: var(--bg-elevated);
    color: var(--text-muted);
    font-weight: 600;
  }
  .keys {
    color: var(--text-muted);
    white-space: nowrap;
  }
  .note {
    margin: 0 0 var(--space-5);
    font-size: var(--text-sm);
  }
  .buttons button:disabled {
    opacity: 0.5;
  }
</style>

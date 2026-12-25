<script lang="ts">
  // The document a page acts on: its sheet, its name, where it is, and whether it is saved.
  import { t } from '../../../i18n/t';
  import { documents } from '../../../state/documents.svelte';
  import { folderOf } from '../format';
  import Sheet from './Sheet.svelte';

  const doc = $derived(documents.active);
  /** The end of the path is what tells folders apart; the whole of it is in the tooltip. */
  const folder = $derived(doc.path ? folderOf(doc.path).split(/[\\/]/).filter(Boolean).slice(-2).join(doc.path.includes('\\') ? '\\' : '/') : '');
  const state = $derived(documents.isDirty(doc.id) ? 'props.unsaved' : doc.path ? 'props.saved' : 'props.notSaved');
</script>

<aside class="doc" aria-label={t('props.document')}>
  <Sheet text={doc.text} />
  <p class="name" title={doc.name}>{doc.name}</p>
  {#if doc.path}<p class="muted" title={doc.path}>{folder}</p>{/if}
  <p class="muted">{t(state)}</p>
</aside>

<style>
  .doc {
    --sheet-text: 6.5px;
    min-inline-size: 0;
  }
  p {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    margin-block-start: var(--space-6);
    font-size: var(--text-md);
    font-weight: 600;
  }
  .muted {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
</style>

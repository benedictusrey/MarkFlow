<script lang="ts">
  import { t } from '../i18n/t';
  import type { DiffLine } from '../ipc/api';
  import DialogShell from './DialogShell.svelte';
  import DiffView from './DiffView.svelte';

  interface Props {
    name: string;
    lines: DiffLine[];
    /** Nothing to decide: one Close button. */
    readOnly?: boolean;
    onanswer: (choice: 'mine' | 'disk' | 'cancel') => void;
  }
  let { name, lines, readOnly = false, onanswer }: Props = $props();
</script>

<DialogShell title={t('compare.title', { name })} titleId="compare-title" wide oncancel={() => onanswer('cancel')} onconfirm={() => onanswer(readOnly ? 'cancel' : 'mine')}>
  {#if !readOnly}<p>{t('compare.body')}</p>{/if}
  <DiffView {lines} />
  <div class="buttons">
    {#if readOnly}
      <button type="button" data-default onclick={() => onanswer('cancel')}>{t('dialog.close')}</button>
    {:else}
      <button type="button" data-default onclick={() => onanswer('mine')}>{t('bar.keepMine')}</button>
      <button type="button" onclick={() => onanswer('disk')}>{t('bar.loadFromDisk')}</button>
    {/if}
  </div>
</DialogShell>

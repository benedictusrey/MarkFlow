<script lang="ts">
  import { t } from '../i18n/t';
  import type { DiffLine } from '../ipc/api';
  import DialogShell from './DialogShell.svelte';
  import DiffView from './DiffView.svelte';

  interface Props {
    name: string;
    lines: DiffLine[];
    onanswer: (choice: 'mine' | 'disk' | 'cancel') => void;
  }
  let { name, lines, onanswer }: Props = $props();
</script>

<DialogShell title={t('compare.title', { name })} titleId="compare-title" wide oncancel={() => onanswer('cancel')} onconfirm={() => onanswer('mine')}>
  <p>{t('compare.body')}</p>
  <DiffView {lines} />
  <div class="buttons">
    <button type="button" data-default onclick={() => onanswer('mine')}>{t('bar.keepMine')}</button>
    <button type="button" onclick={() => onanswer('disk')}>{t('bar.loadFromDisk')}</button>
  </div>
</DialogShell>

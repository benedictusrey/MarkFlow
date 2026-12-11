<script lang="ts">
  // The release notes shipped with the app, drawn by the same renderer as the preview.
  import { onMount } from 'svelte';
  import Preview from '../../reader/Preview.svelte';
  import { t } from '../../i18n/t';
  import DialogShell from '../DialogShell.svelte';

  interface Props {
    onclose: () => void;
  }
  let { onclose }: Props = $props();

  let notes: string | null = $state(null);
  onMount(() => {
    void import('../../help/whatsnew.md?raw').then((m) => (notes = m.default));
  });
</script>

<DialogShell title={t('help.whatsNew')} titleId="whatsnew-title" wide oncancel={onclose} onconfirm={onclose}>
  <div class="notes">
    {#if notes !== null}
      <Preview text={notes} path={null} docId="whatsnew" />
    {/if}
  </div>
  <div class="buttons">
    <button type="button" data-default onclick={onclose}>{t('dialog.close')}</button>
  </div>
</DialogShell>

<style>
  .notes {
    max-block-size: 55vh;
    overflow-y: auto;
    margin-block-end: var(--space-5);
  }
</style>

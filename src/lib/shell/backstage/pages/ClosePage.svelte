<script lang="ts">
  import { displayKeys, formatKeys } from '../../../commands/keymap';
  import { execute, getContext } from '../../../commands/registry';
  import { t } from '../../../i18n/t';
  import Action from '../parts/Action.svelte';
  import { closeBackstage } from '../backstageState.svelte';

  const keys = (id: string) => formatKeys(displayKeys(id), getContext().platform);

  /** Closing a document is done in the document: the backstage steps aside first, so any question is asked over it. */
  function leave(id: string) {
    closeBackstage();
    void execute(id);
  }
</script>

<div class="page">
  <Action label={t('file.close')} hint={t('close.closeHint')} keys={keys('file.close')} onclick={() => leave('file.close')} />
  <Action label={t('file.closeAll')} hint={t('close.closeAllHint')} onclick={() => leave('file.closeAll')} />
  <!-- Exit asks about unsaved work over the backstage; cancelling it leaves the backstage where it is. -->
  <Action label={t('file.exit')} hint={t('close.exitHint')} onclick={() => void execute('file.exit')} />
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-2);
    max-inline-size: 640px;
  }
</style>

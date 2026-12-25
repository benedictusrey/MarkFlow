<script lang="ts">
  import { displayKeys, formatKeys } from '../../../commands/keymap';
  import { execute, getContext } from '../../../commands/registry';
  import { t } from '../../../i18n/t';
  import Files from '@lucide/svelte/icons/files';
  import LogOut from '@lucide/svelte/icons/log-out';
  import X from '@lucide/svelte/icons/x';
  import Action from '../parts/Action.svelte';
  import DocCard from '../parts/DocCard.svelte';
  import { closeBackstage } from '../backstageState.svelte';

  const keys = (id: string) => formatKeys(displayKeys(id), getContext().platform);

  /** Closing a document is done in the document: the backstage steps aside first, so any question is asked over it. */
  function leave(id: string) {
    closeBackstage();
    void execute(id);
  }
</script>

<div class="bs-two">
  <div class="bs-group">
    <Action primary icon={X} label={t('file.close')} hint={t('close.closeHint')} keys={keys('file.close')} onclick={() => leave('file.close')} />
    <Action icon={Files} label={t('file.closeAll')} hint={t('close.closeAllHint')} onclick={() => leave('file.closeAll')} />
    <!-- Exit asks about unsaved work over the backstage; cancelling it leaves the backstage where it is. -->
    <Action icon={LogOut} label={t('file.exit')} hint={t('close.exitHint')} onclick={() => void execute('file.exit')} />
  </div>
  <DocCard />
</div>

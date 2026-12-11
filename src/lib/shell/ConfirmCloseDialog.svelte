<script lang="ts">
  import { t } from '../i18n/t';
  import type { PromptAnswer } from '../state/documents.svelte';
  import DialogShell from './DialogShell.svelte';

  interface Props {
    kind: 'close' | 'revert';
    name: string;
    onanswer: (a: PromptAnswer) => void;
  }
  let { kind, name, onanswer }: Props = $props();
</script>

<DialogShell
  title={kind === 'close' ? t('dialog.saveChangesTitle', { name }) : t('dialog.revertTitle', { name })}
  titleId="confirm-close-title"
  oncancel={() => onanswer('cancel')}
  onconfirm={() => onanswer(kind === 'close' ? 'save' : 'discard')}
>
  <p>{kind === 'close' ? t('dialog.saveChangesBody') : t('dialog.revertBody')}</p>
  <div class="buttons">
    {#if kind === 'close'}
      <button type="button" data-default onclick={() => onanswer('save')}>{t('dialog.save')}</button>
      <button type="button" onclick={() => onanswer('discard')}>{t('dialog.dontSave')}</button>
    {:else}
      <button type="button" data-default onclick={() => onanswer('discard')}>{t('dialog.revert')}</button>
    {/if}
    <button type="button" onclick={() => onanswer('cancel')}>{t('dialog.cancel')}</button>
  </div>
</DialogShell>

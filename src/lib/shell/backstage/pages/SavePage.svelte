<script lang="ts">
  import { displayKeys, formatKeys } from '../../../commands/keymap';
  import { get, getContext } from '../../../commands/registry';
  import { t } from '../../../i18n/t';
  import { documents } from '../../../state/documents.svelte';
  import Action from '../parts/Action.svelte';
  import { closeBackstage } from '../backstageState.svelte';

  const keys = (id: string) => formatKeys(displayKeys(id), getContext().platform);
  const canRevert = $derived(documents.active.path !== null && (get('file.revert')?.enabled?.(getContext()) ?? true));

  /** The document is done with: the backstage steps aside once the work is saved (and stays when the dialog is cancelled). */
  async function done(work: Promise<boolean>) {
    if (await work) closeBackstage();
  }
</script>

<div class="page">
  <Action label={t('file.save')} hint={t('save.saveHint')} keys={keys('file.save')} onclick={() => void done(documents.save(documents.active.id))} />
  <Action label={t('file.saveAs')} hint={t('save.saveAsHint')} keys={keys('file.saveAs')} onclick={() => void done(documents.saveAs(documents.active.id))} />
  <Action label={t('file.saveAll')} hint={t('save.saveAllHint')} onclick={() => void done(documents.saveAll())} />
  <Action label={t('file.saveCopy')} hint={t('save.saveCopyHint')} onclick={() => void done(documents.saveCopy(documents.active.id))} />
  <Action
    label={t('file.revert')}
    hint={t('save.revertHint')}
    disabled={!canRevert}
    reason={t('save.revertDisabled')}
    onclick={() => void done(documents.revert(documents.active.id))}
  />
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-2);
    max-inline-size: 640px;
  }
</style>

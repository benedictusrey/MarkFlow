<script lang="ts">
  import { t } from '../../../i18n/t';
  import Action from '../parts/Action.svelte';
  import { closeBackstage } from '../backstageState.svelte';
  import { exportPlainText } from '../exportText';

  async function text() {
    if (await exportPlainText()) closeBackstage();
  }
  const later = t('common.notAvailableYet');
</script>

<div class="page">
  <Action label={t('export.textLabel')} hint={t('export.textHint')} onclick={() => void text()} />
  <Action label={t('export.htmlLabel')} hint={t('export.htmlHint')} disabled reason={later} onclick={() => {}} />
  <Action label={t('export.pdfLabel')} hint={t('export.pdfHint')} disabled reason={later} onclick={() => {}} />
  <Action label={t('export.docxLabel')} hint={t('export.docxHint')} disabled reason={later} onclick={() => {}} />
  <Action label={t('export.richText')} hint={t('export.richTextHint')} disabled reason={later} onclick={() => {}} />
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-2);
    max-inline-size: 640px;
  }
</style>

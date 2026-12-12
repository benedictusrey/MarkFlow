<script lang="ts">
  // Printing arrives with a later task; the page and its controls are here so the File menu has its shape.
  import { t } from '../../../i18n/t';
  import Action from '../parts/Action.svelte';

  const later = t('common.notAvailableYet');
</script>

<div class="page">
  <p class="note">{t('print.note')}</p>
  <Action label={t('file.print')} hint={t('print.hint')} disabled reason={later} onclick={() => {}} />
  <div class="options">
    <label>{t('print.pageSize')}
      <select disabled title={later}><option>A4</option></select>
    </label>
    <label>{t('print.margins')}
      <select disabled title={later}><option>{t('print.marginsNormal')}</option></select>
    </label>
    <label class="check"><input type="checkbox" disabled title={later} /> {t('print.headerFooter')}</label>
  </div>
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-4);
    max-inline-size: 640px;
  }
  .note {
    margin: 0;
    padding-inline: var(--space-5);
    color: var(--text-muted);
  }
  .options {
    display: grid;
    gap: var(--space-4);
    padding-inline: var(--space-5);
    opacity: 0.6;
  }
  label {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
  }
  .check {
    display: flex;
    gap: var(--space-4);
    align-items: center;
  }
  select {
    min-inline-size: 180px;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
  }
</style>

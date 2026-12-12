<script lang="ts">
  import { t } from '../../../i18n/t';
  import Action from '../parts/Action.svelte';
  import { closeBackstage } from '../backstageState.svelte';
  import { exportPlainText } from '../exportText';
  import { execute } from '../../../commands/registry';
  import { exportDocument, type ExportKind } from '../../../export/exportDoc';
  import { exportPrefs } from '../../../export/prefs.svelte';

  let busy = $state(false);

  async function text() {
    if (await exportPlainText()) closeBackstage();
  }
  async function file(kind: ExportKind) {
    if (busy) return;
    busy = true;
    try {
      if (await exportDocument(kind)) closeBackstage();
    } finally {
      busy = false;
    }
  }
  function rich() {
    // The editor takes the focus back when the copy is done; the backstage steps aside first.
    closeBackstage();
    void execute('edit.copyRich');
  }
</script>

<div class="page" aria-busy={busy}>
  <Action label={t('export.textLabel')} hint={t('export.textHint')} onclick={() => void text()} />
  <Action label={t('export.htmlLabel')} hint={t('export.htmlHint')} onclick={() => void file('html')} />
  <Action label={t('export.pdfLabel')} hint={t('export.pdfHint')} onclick={() => void file('pdf')} />
  <Action label={t('export.docxLabel')} hint={t('export.docxHint')} onclick={() => void file('docx')} />
  <Action label={t('export.richText')} hint={t('export.richTextHint')} onclick={rich} />

  <section class="options" aria-label={t('export.options')}>
    <fieldset>
      <legend>{t('export.look')}</legend>
      <label class="check"><input type="radio" name="export-theme" value="current" bind:group={exportPrefs.theme} /> {t('export.themeCurrent')}</label>
      <label class="check"><input type="radio" name="export-theme" value="clean" bind:group={exportPrefs.theme} /> {t('export.themeClean')}</label>
    </fieldset>
    <label class="check">
      <input type="checkbox" bind:checked={exportPrefs.keepRemote} aria-describedby="export-remote-hint" />
      {t('export.keepRemote')}
    </label>
    <p class="note" id="export-remote-hint">{t('export.keepRemoteHint')}</p>
    <p class="note">{t('export.pdfLook')}</p>
  </section>
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-2);
    max-inline-size: 640px;
  }
  .options {
    display: grid;
    gap: var(--space-4);
    margin-block-start: var(--space-6);
    padding-inline: var(--space-5);
  }
  fieldset {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    margin-block-end: var(--space-3);
    padding: 0;
    color: var(--text-muted);
  }
  .check {
    display: flex;
    gap: var(--space-4);
    align-items: center;
  }
  input {
    margin: 0;
    accent-color: var(--accent);
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .note {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
</style>

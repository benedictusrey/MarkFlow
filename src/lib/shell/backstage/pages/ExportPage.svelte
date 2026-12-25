<script lang="ts">
  import { t } from '../../../i18n/t';
  import ClipboardCopy from '@lucide/svelte/icons/clipboard-copy';
  import FileCode from '@lucide/svelte/icons/file-code';
  import FileText from '@lucide/svelte/icons/file-text';
  import FileType from '@lucide/svelte/icons/file-type';
  import Text from '@lucide/svelte/icons/text';
  import Action from '../parts/Action.svelte';
  import DocCard from '../parts/DocCard.svelte';
  import ChoiceRow from '../preferences/ChoiceRow.svelte';
  import ToggleRow from '../preferences/ToggleRow.svelte';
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

<div class="bs-two" aria-busy={busy}>
  <div>
    <div class="bs-group">
      <Action primary icon={FileText} label={t('export.pdfLabel')} hint={t('export.pdfHint')} disabled={busy} onclick={() => void file('pdf')} />
      <Action icon={FileType} label={t('export.docxLabel')} hint={t('export.docxHint')} disabled={busy} onclick={() => void file('docx')} />
      <Action icon={FileCode} label={t('export.htmlLabel')} hint={t('export.htmlHint')} disabled={busy} onclick={() => void file('html')} />
      <Action icon={Text} label={t('export.textLabel')} hint={t('export.textHint')} disabled={busy} onclick={() => void text()} />
      <Action icon={ClipboardCopy} label={t('export.richText')} hint={t('export.richTextHint')} disabled={busy} onclick={rich} />
    </div>

    <section aria-label={t('export.options')}>
      <h3>{t('export.options')}</h3>
      <div class="bs-group bs-rows">
        <ChoiceRow
          label={t('export.look')}
          value={exportPrefs.theme}
          options={[
            { value: 'current', label: t('export.themeCurrent') },
            { value: 'clean', label: t('export.themeClean') },
          ] satisfies Array<{ value: 'current' | 'clean'; label: string }>}
          onchange={(theme) => (exportPrefs.theme = theme)}
        />
        <ToggleRow label={t('export.keepRemote')} hint={t('export.keepRemoteHint')} checked={exportPrefs.keepRemote} onchange={(on) => (exportPrefs.keepRemote = on)} />
      </div>
      <p class="bs-note after">{t('export.pdfLook')}</p>
    </section>
  </div>
  <DocCard />
</div>

<style>
  .after {
    margin-block-start: var(--space-5);
    font-size: var(--text-sm);
  }
</style>

<script lang="ts">
  // How saving works, AutoSave, and how pasted and dropped images are named (A10).
  import { t } from '../../../i18n/t';
  import { settings, update, type Autosave } from '../../../state/settings.svelte';
  import ChoiceRow from './ChoiceRow.svelte';

  /** An empty box puts the default pattern back (null resets the key). */
  function setPattern(input: HTMLInputElement) {
    const value = input.value.trim();
    if (value === settings.files.imageName) return;
    void update({ files: { imageName: value === '' ? null : value } } as Record<string, unknown>).catch(() => (input.value = settings.files.imageName));
  }
</script>

<div class="bs-group bs-rows">
  <ChoiceRow
    label={t('prefs.autosave')}
    value={settings.files.autosave}
    options={[
      { value: 'off', label: t('prefs.autosaveOff') },
      { value: 'afterDelay', label: t('prefs.autosaveDelay') },
      { value: 'onFocusChange', label: t('prefs.autosaveFocus') },
    ] satisfies Array<{ value: Autosave; label: string }>}
    onchange={(autosave) => void update({ files: { autosave } })}
  />
</div>
<p class="hint">{t('prefs.autosaveHint')}</p>
<ul class="bs-group bs-rows facts">
  <li><strong>{t('prefs.filesHotExit')}</strong> {t('prefs.filesHotExitText')}</li>
  <li><strong>{t('prefs.filesHistory')}</strong> {t('prefs.filesHistoryText')}</li>
  <li>
    <strong>{t('prefs.filesImages')}</strong>
    {t('prefs.filesImagesText')}
    <label class="row">
      <span>{t('prefs.filesImageName')}</span>
      <input type="text" spellcheck="false" value={settings.files.imageName} onchange={(e) => setPattern(e.currentTarget)} />
    </label>
  </li>
  <li><strong>{t('prefs.filesAtomic')}</strong> {t('prefs.filesAtomicText')}</li>
</ul>

<style>
  .hint {
    margin: var(--space-4) 0 var(--space-8);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  strong {
    display: block;
    font-weight: 600;
  }
  li {
    padding-block: var(--space-5);
    color: var(--text-muted);
  }
  li strong {
    color: var(--text-primary);
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-6);
    padding-block-start: var(--space-3);
    color: var(--text-primary);
  }
  input {
    flex: 1;
    max-inline-size: 320px;
    block-size: 32px;
    padding: 0 var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
</style>

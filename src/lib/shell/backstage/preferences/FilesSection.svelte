<script lang="ts">
  // How saving works today, and the one thing here that can be changed: how pasted and dropped images are named (A10).

  import { t } from '../../../i18n/t';
  import { settings, update } from '../../../state/settings.svelte';

  /** An empty box puts the default pattern back (null resets the key). */
  function setPattern(input: HTMLInputElement) {
    const value = input.value.trim();
    if (value === settings.files.imageName) return;
    void update({ files: { imageName: value === '' ? null : value } } as Record<string, unknown>).catch(() => (input.value = settings.files.imageName));
  }
</script>

<ul class="facts">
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
  .facts {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  strong {
    display: block;
    font-weight: 600;
  }
  li {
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
    padding: var(--space-2) var(--space-3);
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

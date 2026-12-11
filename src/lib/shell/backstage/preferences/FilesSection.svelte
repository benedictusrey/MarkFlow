<script lang="ts">
  // Nothing here can be changed: this page only describes how saving works today.
  
  import { t } from '../../../i18n/t';
</script>

<ul class="facts">
  <li><strong>{t('prefs.filesHotExit')}</strong> {t('prefs.filesHotExitText')}</li>
  <li><strong>{t('prefs.filesHistory')}</strong> {t('prefs.filesHistoryText')}</li>
  <li><strong>{t('prefs.filesImages')}</strong> {t('prefs.filesImagesText')}</li>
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
</style>

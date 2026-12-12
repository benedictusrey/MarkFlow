<script lang="ts">
  import { execute } from '../../../commands/registry';
  import { t } from '../../../i18n/t';
  import { settings, update } from '../../../state/settings.svelte';
  import ToggleRow from './ToggleRow.svelte';
</script>

<div class="studio">
  <span class="text">
    <span>{t('prefs.themeStudio')}</span>
    <span class="hint">{t('prefs.themeStudioHint')}</span>
  </span>
  <button type="button" onclick={() => void execute('view.themeStudio')}>{t('prefs.openThemeStudio')}</button>
</div>
<ToggleRow label={t('prefs.mica')} hint={t('prefs.micaHint')} checked={settings.appearance.mica} onchange={(mica) => void update({ appearance: { mica } })} />
<ToggleRow label={t('prefs.snapHover')} hint={t('prefs.snapHoverHint')} checked={settings.appearance.snapHover} onchange={(snapHover) => void update({ appearance: { snapHover } })} />

<style>
  .studio {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    padding: var(--space-3) 0 var(--space-5);
  }
  .text {
    display: grid;
  }
  .hint {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  button {
    flex: none;
    padding: var(--space-3) var(--space-6);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-primary);
    font: inherit;
    cursor: pointer;
  }
  button:hover {
    background: var(--bg-elevated);
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>

<script lang="ts">
  import { execute } from '../../../commands/registry';
  import { t } from '../../../i18n/t';
  import { settings, update, type Density } from '../../../state/settings.svelte';
  import ChoiceRow from './ChoiceRow.svelte';
  import ToggleRow from './ToggleRow.svelte';
</script>

<div class="bs-group bs-rows">
  <div class="studio">
    <span class="text">
      <span>{t('prefs.themeStudio')}</span>
      <span class="hint">{t('prefs.themeStudioHint')}</span>
    </span>
    <button type="button" onclick={() => void execute('view.themeStudio')}>{t('prefs.openThemeStudio')}</button>
  </div>
  <ChoiceRow
    label={t('prefs.density')}
    value={settings.appearance.density}
    options={(['compact', 'normal', 'comfortable'] satisfies Density[]).map((value) => ({ value, label: t(`prefs.density.${value}`) }))}
    onchange={(density) => void update({ appearance: { density } })}
  />
  <ChoiceRow
    label={t('prefs.sidebarSide')}
    value={settings.ui.sidebar.side}
    options={(['left', 'right'] as const).map((value) => ({ value, label: t(`prefs.sidebarSide.${value}`) }))}
    onchange={(side) => void update({ ui: { sidebar: { side } } })}
  />
  <ToggleRow label={t('prefs.mica')} hint={t('prefs.micaHint')} checked={settings.appearance.mica} onchange={(mica) => void update({ appearance: { mica } })} />
  <ToggleRow label={t('prefs.snapHover')} hint={t('prefs.snapHoverHint')} checked={settings.appearance.snapHover} onchange={(snapHover) => void update({ appearance: { snapHover } })} />
</div>

<style>
  .studio {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    min-block-size: 48px;
    padding-block: var(--space-4);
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
    block-size: 32px;
    padding: 0 var(--space-6);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    cursor: default;
  }
  button:hover {
    border-color: var(--accent);
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>

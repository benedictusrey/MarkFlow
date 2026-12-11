<script lang="ts">
  import { t } from '../../../i18n/t';
  import { settings, update, type RibbonMode } from '../../../state/settings.svelte';
  import ChoiceRow from './ChoiceRow.svelte';
  import QatEditor from './QatEditor.svelte';
  import ToggleRow from './ToggleRow.svelte';
</script>

<ChoiceRow
  label={t('prefs.ribbonMode')}
  value={settings.ui.ribbonMode}
  options={[
    { value: 'classic', label: t('prefs.ribbonClassic') },
    { value: 'simplified', label: t('prefs.ribbonSimplified') },
    { value: 'autoHide', label: t('prefs.ribbonAutoHide') },
  ] satisfies Array<{ value: RibbonMode; label: string }>}
  onchange={(ribbonMode) => void update({ ui: { ribbonMode } })}
/>
<ToggleRow label={t('prefs.followSystem')} hint={t('prefs.followSystemHint')} checked={settings.theme.followSystem} onchange={(followSystem) => void update({ theme: { followSystem } })} />
<QatEditor />

<script lang="ts">
  import { t } from '../../../i18n/t';
  import { settings, update, type RibbonMode } from '../../../state/settings.svelte';
  import { updates } from '../../../state/updates.svelte';
  import ChoiceRow from './ChoiceRow.svelte';
  import QatEditor from './QatEditor.svelte';
  import ToggleRow from './ToggleRow.svelte';
</script>

<div class="bs-group bs-rows">
  <ChoiceRow
    label={t('prefs.onStart')}
    value={settings.general.onStart}
    options={[
      { value: 'session', label: t('prefs.onStartSession') },
      { value: 'empty', label: t('prefs.onStartEmpty') },
    ] satisfies Array<{ value: 'session' | 'empty'; label: string }>}
    onchange={(onStart) => void update({ general: { onStart } })}
  />
  <ChoiceRow
    label={t('prefs.openIn')}
    value={settings.general.openIn}
    options={[
      { value: 'markdown', label: t('prefs.openInMarkdown') },
      { value: 'preview', label: t('prefs.openInPreview') },
    ] satisfies Array<{ value: 'markdown' | 'preview'; label: string }>}
    onchange={(openIn) => void update({ general: { openIn } })}
  />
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
  <ToggleRow
    label={t('prefs.updatesOnStart')}
    hint={updates.configured ? t('prefs.updatesOnStartHint') : t('prefs.updatesUnavailable')}
    checked={updates.configured && settings.updates.checkOnStart}
    disabled={!updates.configured}
    onchange={(checkOnStart) => void update({ updates: { checkOnStart } })}
  />
</div>
<QatEditor />

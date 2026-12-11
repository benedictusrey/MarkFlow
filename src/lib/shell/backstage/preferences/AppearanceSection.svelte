<script lang="ts">
  import { t } from '../../../i18n/t';
  import { settings, update } from '../../../state/settings.svelte';
  import ToggleRow from './ToggleRow.svelte';
</script>

<ToggleRow label={t('prefs.mica')} hint={t('prefs.micaHint')} checked={settings.appearance.mica} onchange={(mica) => void update({ appearance: { mica } })} />
<ToggleRow label={t('prefs.snapHover')} hint={t('prefs.snapHoverHint')} checked={settings.appearance.snapHover} onchange={(snapHover) => void update({ appearance: { snapHover } })} />

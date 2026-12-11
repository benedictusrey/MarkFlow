<script lang="ts">
  import { t } from '../../../i18n/t';
  import { settings, update, type PreviewFont } from '../../../state/settings.svelte';
  import ChoiceRow from './ChoiceRow.svelte';
  import ToggleRow from './ToggleRow.svelte';
</script>

<ChoiceRow
  label={t('prefs.previewFont')}
  value={settings.preview.font}
  options={[
    { value: 'sans', label: t('prefs.fontSans') },
    { value: 'serif', label: t('prefs.fontSerif') },
  ] satisfies Array<{ value: PreviewFont; label: string }>}
  onchange={(font) => void update({ preview: { font } })}
/>
<ToggleRow label={t('prefs.remoteImages')} hint={t('prefs.remoteImagesHint')} checked={settings.preview.remoteImages} onchange={(remoteImages) => void update({ preview: { remoteImages } })} />

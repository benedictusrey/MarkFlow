<script lang="ts">
  import { t } from '../../../i18n/t';
  import { settings, update, type PageWidth, type PreviewFont } from '../../../state/settings.svelte';
  import { PREVIEW_LEADING, PREVIEW_SIZE } from '../../../state/look';
  import ChoiceRow from './ChoiceRow.svelte';
  import NumberRow from './NumberRow.svelte';
  import ToggleRow from './ToggleRow.svelte';
</script>

<div class="bs-group bs-rows">
  <ChoiceRow
    label={t('prefs.previewFont')}
    value={settings.preview.font}
    options={[
      { value: 'sans', label: t('prefs.fontSans') },
      { value: 'serif', label: t('prefs.fontSerif') },
    ] satisfies Array<{ value: PreviewFont; label: string }>}
    onchange={(font) => void update({ preview: { font } })}
  />
  <NumberRow label={t('prefs.fontSize')} value={settings.preview.fontSize} min={PREVIEW_SIZE.min} max={PREVIEW_SIZE.max} step={1} unit="px" onchange={(fontSize) => void update({ preview: { fontSize } })} />
  <NumberRow label={t('prefs.lineHeight')} value={settings.preview.lineHeight} min={PREVIEW_LEADING.min} max={PREVIEW_LEADING.max} step={0.05} onchange={(lineHeight) => void update({ preview: { lineHeight } })} />
  <ChoiceRow
    label={t('view.width')}
    value={settings.preview.width}
    options={(['narrow', 'normal', 'wide', 'full'] satisfies PageWidth[]).map((value) => ({ value, label: t(`view.width.${value}`) }))}
    onchange={(width) => void update({ preview: { width } })}
  />
  <ToggleRow label={t('view.pageView')} hint={t('prefs.pageViewHint')} checked={settings.preview.page} onchange={(page) => void update({ preview: { page } })} />
  <ToggleRow label={t('prefs.justify')} checked={settings.preview.justify} onchange={(justify) => void update({ preview: { justify } })} />
  <ToggleRow label={t('prefs.remoteImages')} hint={t('prefs.remoteImagesHint')} checked={settings.preview.remoteImages} onchange={(remoteImages) => void update({ preview: { remoteImages } })} />
</div>

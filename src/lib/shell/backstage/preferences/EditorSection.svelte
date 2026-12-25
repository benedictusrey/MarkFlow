<script lang="ts">
  import { t } from '../../../i18n/t';
  import { settings, update, type EditorFont } from '../../../state/settings.svelte';
  import ChoiceRow from './ChoiceRow.svelte';
  import NumberRow from './NumberRow.svelte';
  import ToggleRow from './ToggleRow.svelte';
</script>

<div class="bs-group bs-rows">
  <ChoiceRow
    label={t('prefs.editorFont')}
    value={settings.editor.font}
    options={(['mono', 'system', 'sans', 'serif'] satisfies EditorFont[]).map((value) => ({ value, label: t(`prefs.editorFont.${value}`) }))}
    onchange={(font) => void update({ editor: { font } })}
  />
  <NumberRow label={t('prefs.fontSize')} value={settings.editor.fontSize} min={10} max={32} step={1} unit="px" onchange={(fontSize) => void update({ editor: { fontSize } })} />
  <NumberRow label={t('prefs.lineHeight')} value={settings.editor.lineHeight} min={1.2} max={2.4} step={0.05} onchange={(lineHeight) => void update({ editor: { lineHeight } })} />
  <ToggleRow label={t('prefs.lineNumbers')} checked={settings.editor.lineNumbers} onchange={(lineNumbers) => void update({ editor: { lineNumbers } })} />
  <ToggleRow label={t('prefs.wordWrap')} checked={settings.editor.wordWrap} onchange={(wordWrap) => void update({ editor: { wordWrap } })} />
  <ToggleRow label={t('prefs.readableWidth')} hint={t('prefs.readableWidthHint')} checked={settings.editor.readableWidth} onchange={(readableWidth) => void update({ editor: { readableWidth } })} />
  <ToggleRow label={t('prefs.syntaxMarks')} hint={t('prefs.syntaxMarksHint')} checked={settings.editor.syntaxMarks} onchange={(syntaxMarks) => void update({ editor: { syntaxMarks } })} />
  <ToggleRow label={t('prefs.focusMode')} hint={t('prefs.focusModeHint')} checked={settings.editor.focusMode} onchange={(focusMode) => void update({ editor: { focusMode } })} />
  <ToggleRow label={t('prefs.typewriter')} hint={t('prefs.typewriterHint')} checked={settings.editor.typewriter} onchange={(typewriter) => void update({ editor: { typewriter } })} />
</div>

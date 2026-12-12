// The sections MarkFlow itself puts on the Preferences page. AI providers sit between Suggestions and Appearance (order 50).
import { t } from '../../../i18n/t';
import AdvancedSection from './AdvancedSection.svelte';
import AiSection from './AiSection.svelte';
import AppearanceSection from './AppearanceSection.svelte';
import EditorSection from './EditorSection.svelte';
import FilesSection from './FilesSection.svelte';
import GeneralSection from './GeneralSection.svelte';
import KeyboardSection from './KeyboardSection.svelte';
import PreviewSection from './PreviewSection.svelte';
import SuggestionsSection from './SuggestionsSection.svelte';
import { registerPreferencesSection } from './registry.svelte';

export function registerBuiltinSections(): () => void {
  const offs = [
    registerPreferencesSection({ id: 'general', title: t('prefs.general'), order: 10, component: GeneralSection }),
    registerPreferencesSection({ id: 'editor', title: t('prefs.editor'), order: 20, component: EditorSection }),
    registerPreferencesSection({ id: 'preview', title: t('prefs.preview'), order: 30, component: PreviewSection }),
    registerPreferencesSection({ id: 'suggestions', title: t('prefs.suggestions'), order: 40, component: SuggestionsSection }),
    registerPreferencesSection({ id: 'ai', title: t('prefs.ai'), order: 50, component: AiSection }),
    registerPreferencesSection({ id: 'appearance', title: t('prefs.appearance'), order: 60, component: AppearanceSection }),
    registerPreferencesSection({ id: 'files', title: t('prefs.files'), order: 70, component: FilesSection }),
    registerPreferencesSection({ id: 'keyboard', title: t('prefs.keyboard'), order: 80, component: KeyboardSection }),
    registerPreferencesSection({ id: 'advanced', title: t('prefs.advanced'), order: 90, component: AdvancedSection }),
  ];
  return () => offs.forEach((off) => off());
}

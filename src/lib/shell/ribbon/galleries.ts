// The galleries the ribbon draws. The Styles gallery lists Normal and the six heading levels.
import { activeEditor } from '../../editor/active';
import { previewStyle } from '../../editor/stylePreview';
import { t } from '../../i18n/t';
import { registerGallery, type GalleryEntry } from './state.svelte';

const LEVELS = [0, 1, 2, 3, 4, 5, 6] as const;

function styles(): GalleryEntry[] {
  return LEVELS.map((level) => ({
    id: `heading${level}`,
    label: level === 0 ? t('format.paragraph') : t('format.heading', { level }),
    command: `format.heading${level}`,
    sample: level === 0 ? 'p' : `h${level}`,
    preview: (on: boolean) => {
      const ed = activeEditor();
      if (ed) previewStyle(ed.view, on ? level : null);
    },
  }));
}

/** Register the ribbon's galleries; returns a function that removes them again. */
export function registerRibbonGalleries(): () => void {
  const offs = [registerGallery('styles', styles)];
  return () => offs.forEach((off) => off());
}

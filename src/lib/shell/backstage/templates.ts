// The templates of the New page. This module is only ever imported on demand, so the text of seven documents
// stays out of the start-up bundle.
import { t } from '../../i18n/t';
import blog from './template-files/Blog post.md?raw';
import changelog from './template-files/Changelog.md?raw';
import journal from './template-files/Journal entry.md?raw';
import meeting from './template-files/Meeting notes.md?raw';
import note from './template-files/Note.md?raw';
import readme from './template-files/README.md?raw';
import slides from './template-files/Slide outline.md?raw';

export interface BundledTemplate {
  name: string;
  text: string;
}

export const bundledTemplates: BundledTemplate[] = [
  { name: t('template.note'), text: note },
  { name: t('template.meeting'), text: meeting },
  { name: t('template.readme'), text: readme },
  { name: t('template.blog'), text: blog },
  { name: t('template.changelog'), text: changelog },
  { name: t('template.journal'), text: journal },
  { name: t('template.slides'), text: slides },
].map((t) => ({ ...t, text: t.text.replace(/\r\n/g, '\n') }));

// The templates of the New page. This module is only ever imported on demand, so the text of seven documents
// stays out of the start-up bundle.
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
  { name: 'Note', text: note },
  { name: 'Meeting notes', text: meeting },
  { name: 'README', text: readme },
  { name: 'Blog post', text: blog },
  { name: 'Changelog', text: changelog },
  { name: 'Journal entry', text: journal },
  { name: 'Slide outline', text: slides },
].map((t) => ({ ...t, text: t.text.replace(/\r\n/g, '\n') }));

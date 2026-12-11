// The headings of a document as the Markdown renderer sees them (with GitHub-style slugs, duplicates numbered).
import { renderMarkdown, type Heading } from '../ipc/api';

export async function headingsOf(text: string): Promise<Heading[]> {
  return (await renderMarkdown(text, { sourcepos: false })).headings;
}

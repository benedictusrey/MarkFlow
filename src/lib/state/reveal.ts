// Open a file and put the caret on a line of it (search results, quick open).
import { activeEditor } from '../editor/active';
import { goToLine } from '../editor/goto';
import { documents } from './documents.svelte';
import { setMode, ui } from './ui.svelte';

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Open `path` (or switch to its tab) and, with a `line`, move the caret there and bring it into view. */
export async function openAtLine(path: string, line?: number): Promise<boolean> {
  const id = await documents.open(path);
  if (!id) return false;
  if (ui.mode === 'preview' && !ui.split) setMode('markdown');
  // The editor swaps the document in a moment after the store changes.
  for (let i = 0; i < 30; i++) {
    const ed = activeEditor();
    if (ed && ed.docId === id) {
      if (line !== undefined) goToLine(ed.view, line);
      ed.focus();
      return true;
    }
    await frame();
  }
  return true;
}

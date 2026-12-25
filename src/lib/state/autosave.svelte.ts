// AutoSave: writes documents that have a file, a second after typing stops or when the user leaves them.
import { activeEditor } from '../editor/active';
import { documents, type Doc } from './documents.svelte';
import { settings } from './settings.svelte';
import { isSettingsFile } from './settingsFile';

export const AUTOSAVE_MS = 1000;

/** Start saving as the setting says; returns a function that stops it. */
export function startAutosave(): () => void {
  /** The text a save failed on: tried again only once it has changed. */
  const failed = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  // Whatever needs an answer first (a dialog, a conflict, another encoding) is left to the user.
  const due = (d: Doc) =>
    d.path !== null && documents.isDirty(d.id) && !d.lossy && !d.linkOnly && !d.missing && !d.saving && !documents.hasConflict(d.id) && failed.get(d.id) !== d.text && !isSettingsFile(d.path);

  async function saveDue(): Promise<void> {
    if (documents.quitting || documents.prompt) return;
    // Half a composed character is not text yet.
    if (activeEditor()?.view.composing) return later();
    documents.beforeRead?.();
    for (const d of documents.list.filter(due)) {
      if (await documents.save(d.id, true)) failed.delete(d.id);
      else failed.set(d.id, d.text);
    }
  }
  function later(): void {
    clearTimeout(timer);
    timer = setTimeout(() => void saveDue(), AUTOSAVE_MS);
  }

  const left = () => {
    if (settings.files.autosave !== 'off') void saveDue();
  };
  window.addEventListener('blur', left);
  const stop = $effect.root(() => {
    $effect(() => {
      if (settings.files.autosave !== 'afterDelay') return;
      if (documents.list.filter(due).map((d) => d.text).length > 0) later();
    });
    $effect(() => {
      void documents.activeId;
      if (settings.files.autosave === 'onFocusChange') queueMicrotask(left);
    });
  });
  return () => {
    window.removeEventListener('blur', left);
    clearTimeout(timer);
    stop();
  };
}

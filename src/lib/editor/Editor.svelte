<script lang="ts">
  // The writing surface: one CodeMirror view, with a state per open document swapped in on tab switch.
  // While typing the editor is the source of truth; text that changes in the store from outside (reload,
  // Load from disk, revert, recovery) is applied to the view as one undoable change.
  import { onMount, untrack } from 'svelte';
  import { t } from '../i18n/t';
  import { assetAllowDir } from '../ipc/api';
  import { documents } from '../state/documents.svelte';
  import { settings } from '../state/settings.svelte';
  import { createEditor, type EditorHandle } from './createEditor';
  import { dirOf, resolveImageSrc } from './imageSrc';

  let host: HTMLDivElement;
  let handle: EditorHandle | undefined;
  /** The last text the editor and the store agreed on: what the editor itself pushed, or what it was given. */
  let agreed = '';

  onMount(() => {
    const d = documents.active;
    const h = createEditor(host, d.text, {
      docId: d.id,
      label: t('doc.label'),
      lineNumbers: settings.editor.lineNumbers,
      wordWrap: settings.editor.wordWrap,
      resolveImage: (src) => resolveImageSrc(src, dirOf(documents.active.path)),
    });
    handle = h;
    agreed = d.text;
    const off = h.onChange((text, id) => {
      agreed = text;
      documents.setText(id, text);
    });
    h.focus();
    return () => {
      off();
      h.destroy();
      handle = undefined;
    };
  });

  // Follow the active document and any change made to its text from outside.
  $effect(() => {
    const { id, text } = documents.active;
    untrack(() => {
      const h = handle;
      if (!h) return;
      if (id !== h.docId) {
        h.setDocument(id, text);
        agreed = text;
        h.focus();
      } else if (text !== agreed) {
        h.setText(text);
        agreed = text;
      }
    });
  });

  // Closed documents give their state back.
  const known = new Set<string>();
  $effect(() => {
    const ids = new Set(documents.list.map((d) => d.id));
    untrack(() => {
      for (const id of known) {
        if (!ids.has(id)) {
          handle?.dropDocument(id);
          known.delete(id);
        }
      }
      ids.forEach((id) => known.add(id));
    });
  });

  $effect(() => {
    const { lineNumbers, wordWrap } = settings.editor;
    untrack(() => handle?.setOptions({ lineNumbers, wordWrap }));
  });

  // Local images load through the asset protocol, which needs the document's folder allowed first.
  const allowed = new Set<string>();
  let shown = '';
  $effect(() => {
    const { id, path } = documents.active;
    const dir = dirOf(path);
    untrack(() => {
      const key = `${id}|${path}`;
      // Saved under a new name or folder: relative images mean something else now.
      if (shown.split('|')[0] === id && shown !== key) handle?.refreshImages();
      shown = key;
      if (!dir || allowed.has(dir)) return;
      allowed.add(dir);
      assetAllowDir(dir)
        .then(() => documents.activeId === id && handle?.refreshImages())
        .catch(() => allowed.delete(dir));
    });
  });
</script>

<div
  class="host"
  bind:this={host}
  style:--editor-size="{settings.editor.fontSize}px"
  style:--editor-leading={settings.editor.lineHeight}
  style:--editor-pad={settings.editor.readableWidth ? undefined : 'var(--space-9)'}
></div>

<style>
  .host {
    height: 100%;
    background: var(--bg-editor);
  }
</style>

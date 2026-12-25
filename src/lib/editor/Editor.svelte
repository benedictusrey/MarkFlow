<script lang="ts">
  // The writing surface: one CodeMirror view, with a state per open document swapped in on tab switch.
  // While typing the editor is the source of truth; text that changes in the store from outside (reload,
  // Load from disk, revert, recovery) is applied to the view as one undoable change.
  import { onMount, untrack } from 'svelte';
  import { t } from '../i18n/t';
  import { documents } from '../state/documents.svelte';
  import { clamp, EDITOR_FACE } from '../state/look';
  import { settings } from '../state/settings.svelte';
  import { setDocPathProvider, ignores } from '../suggest/engine.svelte';
  import { forgetChecked } from '../suggest/native';
  import { forgetSnapshots } from './diagnostics';
  import { ui } from '../state/ui.svelte';
  import { notifyActiveChanged, setActiveEditor } from './active';
  import { followCaret, readCaret } from './caret.svelte';
  import { refreshContext, trackEditor } from './context';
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
      hint: t('doc.hint'),
      lineNumbers: settings.editor.lineNumbers,
      wordWrap: settings.editor.wordWrap,
      syntaxMarks: settings.editor.syntaxMarks,
      focusMode: settings.editor.focusMode,
      typewriter: settings.editor.typewriter,
      readOnly: ui.locked,
      // With remote images off no widget is drawn for an http or https image.
      resolveImage: (src) => (!settings.preview.remoteImages && /^https?:/i.test(src.trim()) ? null : resolveImageSrc(src, dirOf(documents.active.path))),
    });
    handle = h;
    // A document's ignored rules are kept under its file; an untitled one has none on disk.
    setDocPathProvider((id) => documents.list.find((x) => x.id === id)?.path ?? null);
    setActiveEditor(h);
    agreed = d.text;
    const off = h.onChange((text, id) => {
      agreed = text;
      documents.setText(id, text);
    });
    h.focus();
    const stopCaret = followCaret(h.view, h.onSelect);
    const stopContext = trackEditor(h);
    // Anything that reads document text from the store first asks the editor to hand over pending typing.
    documents.beforeRead = () => h.flush();
    return () => {
      documents.beforeRead = null;
      setActiveEditor(null);
      stopCaret();
      stopContext();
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
        readCaret(h.view);
        refreshContext(h);
        h.focus();
      } else if (text !== agreed) {
        h.setText(text);
        agreed = text;
        // Handing over pending typing wrote that typing to the store; the outside text is what both now show.
        if (documents.active.text !== text) documents.setText(id, text);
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
          ignores.forget(id);
          forgetSnapshots(id);
          forgetChecked(id);
          known.delete(id);
        }
      }
      ids.forEach((id) => known.add(id));
    });
  });

  $effect(() => {
    const { lineNumbers, wordWrap, syntaxMarks, focusMode, typewriter } = settings.editor;
    untrack(() => handle?.setOptions({ lineNumbers, wordWrap, syntaxMarks, focusMode, typewriter }));
  });

  $effect(() => {
    const readOnly = ui.locked;
    untrack(() => {
      handle?.setOptions({ readOnly });
      notifyActiveChanged();
    });
  });

  // The Remote images setting: the images are looked at again when it changes.
  let remoteShown = settings.preview.remoteImages;
  $effect(() => {
    const on = settings.preview.remoteImages;
    untrack(() => {
      if (on !== remoteShown) handle?.refreshImages();
      remoteShown = on;
    });
  });

  // The backend opens the asset scope to a document's folder when it opens or saves it; a document that
  // moved to another folder (Save as) needs its relative images looked at again.
  let shown = '';
  $effect(() => {
    const { id, path } = documents.active;
    untrack(() => {
      const key = `${id}|${path}`;
      if (shown.split('|')[0] === id && shown !== key) handle?.refreshImages();
      shown = key;
    });
  });
</script>

<div
  class="host"
  class:code-nowrap={!ui.codeWrap}
  bind:this={host}
  style:--editor-size="{clamp(settings.editor.fontSize, 10, 32)}px"
  style:--editor-leading={clamp(settings.editor.lineHeight, 1.2, 2.4)}
  style:--editor-face={EDITOR_FACE[settings.editor.font]}
  style:--editor-pad={settings.editor.readableWidth ? undefined : 'var(--space-9)'}
></div>

<style>
  .host {
    height: 100%;
    background: var(--bg-editor);
  }
  /* The Code tab's Wrap switch: code blocks scroll sideways instead of wrapping. */
  .host.code-nowrap :global(.cm-line.cm-md-codeblock) {
    white-space: pre;
  }
</style>

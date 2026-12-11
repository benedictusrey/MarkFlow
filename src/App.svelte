<script lang="ts">
  import { onMount } from 'svelte';

  let editor: HTMLDivElement;

  onMount(() => {
    editor.focus();
  });
</script>

<!-- Focusable stand-in for the document area; the CodeMirror editor replaces it. -->
<div
  bind:this={editor}
  class="doc"
  role="textbox"
  aria-multiline="true"
  aria-label="Document"
  contenteditable="true"
  spellcheck="false"
  tabindex="0"
></div>

<style>
  .doc {
    height: 100%;
    padding: var(--space-8) var(--space-9);
    background: var(--bg-editor);
    color: var(--text-primary);
    font-size: var(--editor-size);
    line-height: var(--editor-leading);
    outline: none;
    overflow: auto;
  }
</style>

<script lang="ts">
  // Plain text surface until the CodeMirror editor arrives; bound to the active document.
  import { t } from '../i18n/t';
  import { documents } from '../state/documents.svelte';

  let area: HTMLTextAreaElement;

  // Focus on load and whenever the active tab changes.
  $effect(() => {
    void documents.activeId;
    area.focus();
  });

  // When the text changes under the user (reloaded from disk), keep the scroll position and caret.
  let lastId = '';
  let keep: { top: number; start: number; end: number } | null = null;
  $effect.pre(() => {
    const d = documents.active;
    keep = area && d.id === lastId && area.value !== d.text ? { top: area.scrollTop, start: area.selectionStart, end: area.selectionEnd } : null;
    lastId = d.id;
  });
  $effect(() => {
    void documents.active.text;
    if (!keep) return;
    const n = area.value.length;
    area.setSelectionRange(Math.min(keep.start, n), Math.min(keep.end, n));
    area.scrollTop = keep.top;
    keep = null;
  });
</script>

<textarea
  bind:this={area}
  class="doc"
  aria-label={t('doc.label')}
  spellcheck="false"
  value={documents.active.text}
  oninput={(e) => documents.setText(documents.active.id, e.currentTarget.value)}
></textarea>

<style>
  .doc {
    display: block;
    width: 100%;
    height: 100%;
    padding: var(--space-8) var(--space-9);
    border: 0;
    border-radius: 0;
    resize: none;
    background: var(--bg-editor);
    color: var(--text-primary);
    font-family: var(--font-ui);
    font-size: var(--editor-size);
    line-height: var(--editor-leading);
    outline: none;
    overflow: auto;
  }
</style>

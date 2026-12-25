<script lang="ts">
  // A document as a small page, drawn from its own words. A picture of the document, so it is not read out.
  // Spans only: it also stands inside buttons.
  import { sheetLines } from '../sheet';

  let { text }: { text: string } = $props();
  const lines = $derived(sheetLines(text));
</script>

<span class="sheet" aria-hidden="true">
  {#each lines as l, i (i)}<span class="l {l.kind}">{l.text}</span>{/each}
</span>

<style>
  .sheet {
    display: block;
    inline-size: 100%;
    /* The proportions of A4. */
    aspect-ratio: 210 / 297;
    overflow: hidden;
    padding: 11% 11% 0;
    border-radius: 3px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-elevated);
    color: var(--text-muted);
    box-shadow: var(--shadow-raised);
    font-family: var(--font-preview-sans);
    font-size: var(--sheet-text, 6px);
    line-height: 1.5;
    text-align: start;
  }
  .l {
    display: block;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .h1,
  .h2,
  .h3 {
    color: var(--text-primary);
    font-weight: 650;
    line-height: 1.25;
  }
  .h1 {
    margin-block-end: 0.3em;
    font-size: 2em;
  }
  .h2 {
    font-size: 1.35em;
  }
  .h3 {
    font-size: 1.15em;
  }
  .gap {
    block-size: 0.8em;
  }
  .li {
    position: relative;
    padding-inline-start: 1.6em;
    min-block-size: 1.5em;
  }
  .li::before {
    content: '';
    position: absolute;
    inset-block-start: 0.6em;
    inset-inline-start: 0.4em;
    inline-size: 0.35em;
    block-size: 0.35em;
    border-radius: 50%;
    background: currentColor;
  }
  .quote {
    font-style: italic;
  }
  .code {
    font-family: var(--font-code);
    font-size: 0.9em;
    white-space: pre;
  }
</style>

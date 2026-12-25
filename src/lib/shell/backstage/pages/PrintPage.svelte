<script lang="ts">
  // Print: the document on paper, in the clean look (Dawn), with the page size, margins and header and footer as an
  // @page rule. print.css hides everything but the sheet when the page is printed.
  import { onDestroy, onMount } from 'svelte';
  import { t } from '../../../i18n/t';
  import Printer from '@lucide/svelte/icons/printer';
  import ToggleRow from '../preferences/ToggleRow.svelte';
  import { buildExportBody } from '../../../export/build';
  import { exportPrefs, MARGIN_MM } from '../../../export/prefs.svelte';
  import { documents } from '../../../state/documents.svelte';
  import { builtinTheme, DEFAULT_LIGHT } from '../../../theme/builtin';
  import { themeCss } from '../../../theme/apply';
  import { displayKeys, formatKeys } from '../../../commands/keymap';
  import { getContext } from '../../../commands/registry';

  const STYLE_ID = 'mf-print-page';

  let body = $state('');
  let title = $state('');
  let diagramCss = $state<string[]>([]);
  let style: HTMLStyleElement | null = null;

  /** A CSS string: quotes and backslashes escaped, no line breaks, nothing that reads as markup. */
  const cssString = (s: string): string => `"${s.replace(/[\\"]/g, '\\$&').replace(/[\r\n\f]+/g, ' ').replace(/</g, '\\3c ')}"`;

  /** "Page {page} of {pages}" as a CSS `content` value with the page counters in it. */
  function pageLabel(): string {
    return t('print.page')
      .split(/(\{page\}|\{pages\})/)
      .filter((part) => part !== '')
      .map((part) => (part === '{page}' ? 'counter(page)' : part === '{pages}' ? 'counter(pages)' : cssString(part)))
      .join(' ');
  }

  const sheetWidth = $derived(exportPrefs.pageSize === 'A4' ? 210 : 215.9);
  const margin = $derived(MARGIN_MM[exportPrefs.margins]);

  const css = $derived.by(() => {
    const dawn = builtinTheme(DEFAULT_LIGHT);
    // Dawn's variables, on the sheet only.
    const paper = dawn ? themeCss(dawn).replace(/^:root\{/, '.mf-print-sheet{') : '';
    const size = exportPrefs.pageSize === 'A4' ? 'A4' : 'letter';
    const boxes = exportPrefs.headerFooter
      ? ` @top-center { content: ${cssString(title)}; font: 9pt var(--font-ui); } @bottom-center { content: ${pageLabel()}; font: 9pt var(--font-ui); }`
      : '';
    return `${paper}\n${diagramCss.join('\n')}\n@page { size: ${size}; margin: ${margin}mm;${boxes} }`;
  });

  $effect(() => {
    // Read first, so the rule is followed even while the element is not made yet.
    const text = css;
    if (style) style.textContent = text;
  });

  onMount(() => {
    style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.append(style);
    documents.beforeRead?.();
    const doc = documents.active;
    void buildExportBody(doc.text, doc.name).then(
      (b) => {
        body = b.html;
        title = b.title;
        diagramCss = b.diagramCss;
      },
      () => {
        body = '';
      },
    );
  });
  onDestroy(() => {
    style?.remove();
    style = null;
  });

  const keys = formatKeys(displayKeys('file.print'), getContext().platform);
</script>

<div class="page">
  <div class="controls">
    <button type="button" class="go" onclick={() => window.print()}>
      <Printer size={18} strokeWidth={1.75} aria-hidden="true" />
      {t('file.print')}
    </button>
    {#if keys}<p class="bs-note keys">{keys}</p>{/if}
    <div class="bs-group bs-rows">
      <label class="field"><span>{t('print.pageSize')}</span>
        <select bind:value={exportPrefs.pageSize}>
          <option value="A4">{t('print.a4')}</option>
          <option value="Letter">{t('print.letter')}</option>
        </select>
      </label>
      <label class="field"><span>{t('print.margins')}</span>
        <select bind:value={exportPrefs.margins}>
          <option value="narrow">{t('print.marginsNarrow')}</option>
          <option value="normal">{t('print.marginsNormal')}</option>
          <option value="wide">{t('print.marginsWide')}</option>
        </select>
      </label>
      <ToggleRow label={t('print.headerFooter')} checked={exportPrefs.headerFooter} onchange={(on) => (exportPrefs.headerFooter = on)} />
    </div>
    <p class="bs-note small">{t('print.note')}</p>
  </div>
  <div class="preview" role="region" aria-label={t('print.preview')}>
    <div class="mf-print-sheet" style:--sheet-width="{sheetWidth}mm" style:--sheet-margin="{margin}mm">
      <div class="mf-prose">
        <!-- Rendered by the backend (sanitised) and enhanced here, as the preview is. -->
        {@html body}
      </div>
    </div>
  </div>
</div>

<style>
  .page {
    display: grid;
    grid-template-columns: 248px minmax(0, 1fr);
    gap: var(--space-9);
    align-items: start;
  }
  .controls {
    display: grid;
    gap: var(--space-6);
  }
  .go {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    block-size: 36px;
    padding: 0 var(--space-7);
    border: 1px solid var(--accent);
    border-radius: var(--radius-control);
    background: var(--accent);
    color: var(--text-on-accent);
    font: inherit;
    font-weight: 600;
    cursor: default;
  }
  .go:hover {
    background: color-mix(in srgb, var(--accent) 88%, var(--text-primary));
  }
  .go:active {
    opacity: 0.85;
  }
  .keys {
    margin-block-start: calc(-1 * var(--space-4));
    text-align: center;
  }
  .keys,
  .small {
    font-size: var(--text-sm);
  }
  .field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    min-block-size: 48px;
  }
  select {
    inline-size: 112px;
    min-inline-size: 0;
    block-size: 32px;
    padding: 0 var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  select:focus-visible,
  .go:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  /* The desk the paper lies on; it takes the height the window has. */
  .preview {
    block-size: calc(100vh - 200px);
    min-block-size: 320px;
    overflow: auto;
    padding: var(--space-8);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-dialog);
    background: var(--bg-panel);
  }
  .preview:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  @container (max-width: 639.98px) {
    .page {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .mf-print-sheet {
    --preview-font: var(--font-preview-sans);
    box-sizing: border-box;
    inline-size: var(--sheet-width);
    padding: var(--sheet-margin);
    margin-inline: auto;
    background: var(--bg-editor);
    color: var(--text-primary);
    box-shadow: var(--shadow-raised);
    /* The sheet is drawn at its real size in millimetres, then shown smaller. */
    zoom: 0.6;
  }
  .mf-print-sheet :global(.mf-prose) {
    inline-size: auto;
    margin: 0;
    padding: 0;
  }
</style>

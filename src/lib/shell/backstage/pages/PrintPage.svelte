<script lang="ts">
  // Print: the document on paper, in the clean look (Dawn), with the page size, margins and header and footer as an
  // @page rule. print.css hides everything but the sheet when the page is printed.
  import { onDestroy, onMount } from 'svelte';
  import { t } from '../../../i18n/t';
  import Action from '../parts/Action.svelte';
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
  <p class="note">{t('print.note')}</p>
  <Action label={t('file.print')} hint={t('print.hint')} {keys} onclick={() => window.print()} />
  <div class="options">
    <label>{t('print.pageSize')}
      <select bind:value={exportPrefs.pageSize}>
        <option value="A4">{t('print.a4')}</option>
        <option value="Letter">{t('print.letter')}</option>
      </select>
    </label>
    <label>{t('print.margins')}
      <select bind:value={exportPrefs.margins}>
        <option value="narrow">{t('print.marginsNarrow')}</option>
        <option value="normal">{t('print.marginsNormal')}</option>
        <option value="wide">{t('print.marginsWide')}</option>
      </select>
    </label>
    <label class="check"><input type="checkbox" bind:checked={exportPrefs.headerFooter} /> {t('print.headerFooter')}</label>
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
    gap: var(--space-4);
    max-inline-size: 640px;
  }
  .note {
    margin: 0;
    padding-inline: var(--space-5);
    color: var(--text-muted);
  }
  .options {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-6);
    align-items: end;
    padding-inline: var(--space-5);
  }
  label {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
  }
  .check {
    display: flex;
    gap: var(--space-4);
    align-items: center;
  }
  select {
    min-inline-size: 140px;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
  }
  select:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  input {
    margin: 0;
    accent-color: var(--accent);
  }
  .preview {
    max-block-size: 60vh;
    overflow: auto;
    padding: var(--space-6);
    border-radius: var(--radius-menu);
    background: var(--bg-panel);
  }
  .preview:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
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

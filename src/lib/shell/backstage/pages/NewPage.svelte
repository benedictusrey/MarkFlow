<script lang="ts">
  import { onMount } from 'svelte';
  import { displayKeys, formatKeys } from '../../../commands/keymap';
  import { getContext } from '../../../commands/registry';
  import { t } from '../../../i18n/t';
  import { docOpen, templatesList, templatesOpenFolder, type Template } from '../../../ipc/api';
  import { documents } from '../../../state/documents.svelte';
  import Action from '../parts/Action.svelte';
  import { closeBackstage } from '../backstageState.svelte';

  /** The bundled templates are a chunk of their own, fetched when this page is first shown. */
  let bundled = $state<Array<{ name: string; text: string }>>([]);
  let mine = $state<Template[]>([]);
  let failed = $state(false);

  onMount(() => {
    void import('../templates').then((m) => (bundled = m.bundledTemplates));
    void templatesList().then((list) => (mine = list), () => {});
  });

  /** What the template holds, in a line: its section headings. */
  const outline = (text: string) => [...text.matchAll(/^##+ +(.+)$/gm)].map((m) => m[1]).slice(0, 4).join(', ');

  /** A new untitled document holding `text`; its name follows its first heading. */
  function create(text: string) {
    const id = documents.newUntitled();
    if (text) documents.setText(id, text);
    closeBackstage();
  }

  async function fromFile(template: Template) {
    try {
      create((await docOpen(template.path)).text);
    } catch {
      failed = true;
    }
  }
</script>

<div class="page">
  <Action label={t('new.blank')} hint={t('new.blankHint')} keys={formatKeys(displayKeys('file.new'), getContext().platform)} onclick={() => create('')} />

  <h3>{t('new.templates')}</h3>
  <ul class="grid">
    {#each bundled as tpl (tpl.name)}
      <li><button type="button" class="card" onclick={() => create(tpl.text)}><span>{tpl.name}</span><span class="peek" aria-hidden="true">{outline(tpl.text)}</span></button></li>
    {/each}
  </ul>

  <h3>{t('new.yours')}</h3>
  {#if mine.length}
    <ul class="grid">
      {#each mine as tpl (tpl.path)}
        <li><button type="button" class="card" onclick={() => void fromFile(tpl)}>{tpl.name}</button></li>
      {/each}
    </ul>
  {:else}
    <p class="note">{t('new.yoursEmpty')}</p>
  {/if}
  {#if failed}<p class="note" role="alert">{t('new.templateFailed')}</p>{/if}
  <Action label={t('new.openFolder')} onclick={() => void templatesOpenFolder().catch(() => (failed = true))} />
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-3);
    max-inline-size: 640px;
  }
  h3 {
    margin: var(--space-6) 0 var(--space-2);
    padding-inline: var(--space-5);
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: var(--space-4);
    margin: 0;
    padding: 0 var(--space-5);
    list-style: none;
  }
  .card {
    inline-size: 100%;
    block-size: 100%;
    padding: var(--space-5);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-menu);
    background: var(--bg-panel);
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .peek {
    display: block;
    margin-block-start: var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .card:hover {
    border-color: var(--accent);
  }
  .card:active {
    background: var(--bg-elevated);
  }
  .card:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .note {
    margin: 0;
    padding-inline: var(--space-5);
    color: var(--text-muted);
  }
</style>

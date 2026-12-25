<script lang="ts">
  import { onMount } from 'svelte';
  import { displayKeys, formatKeys } from '../../../commands/keymap';
  import { getContext } from '../../../commands/registry';
  import { t } from '../../../i18n/t';
  import { docOpen, templatesList, templatesOpenFolder, type Template } from '../../../ipc/api';
  import { documents } from '../../../state/documents.svelte';
  import FileText from '@lucide/svelte/icons/file-text';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Action from '../parts/Action.svelte';
  import Sheet from '../parts/Sheet.svelte';
  import { closeBackstage } from '../backstageState.svelte';

  /** The bundled templates are a chunk of their own, fetched when this page is first shown. */
  let bundled = $state<Array<{ name: string; text: string }>>([]);
  let mine = $state<Template[]>([]);
  let failed = $state(false);

  onMount(() => {
    void import('../templates').then((m) => (bundled = m.bundledTemplates));
    void templatesList().then((list) => (mine = list), () => {});
  });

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

<ul class="grid">
  <li>
    <button type="button" class="card" onclick={() => create('')}>
      <span class="name">{t('new.blank')}</span>
      <span class="keys">{formatKeys(displayKeys('file.new'), getContext().platform)}</span>
      <Sheet text="" />
    </button>
  </li>
  {#each bundled as tpl (tpl.name)}
    <li><button type="button" class="card" onclick={() => create(tpl.text)}><span class="name">{tpl.name}</span><Sheet text={tpl.text} /></button></li>
  {/each}
</ul>

<h3>{t('new.yours')}</h3>
<div class="bs-group">
  {#each mine as tpl (tpl.path)}
    <Action label={tpl.name} icon={FileText} onclick={() => void fromFile(tpl)} />
  {/each}
  <Action label={t('new.openFolder')} icon={FolderOpen} onclick={() => void templatesOpenFolder().catch(() => (failed = true))} />
</div>
{#if mine.length === 0}<p class="bs-note under">{t('new.yoursEmpty')}</p>{/if}
{#if failed}<p class="problem" role="alert">{t('new.templateFailed')}</p>{/if}

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(148px, 1fr));
    gap: var(--space-8) var(--space-7);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .card {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    inline-size: 100%;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  /* The name comes first for a screen reader and under the page for the eye. */
  .card :global(.sheet) {
    order: -1;
    transition: transform var(--motion-base) var(--ease-enter);
  }
  .card:hover :global(.sheet) {
    border-color: var(--accent);
    transform: translateY(-2px);
  }
  .card:active :global(.sheet) {
    transform: none;
  }
  .card:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 4px;
  }
  .keys {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .under {
    margin-block-start: var(--space-4);
    font-size: var(--text-sm);
  }
  .problem {
    margin: var(--space-5) 0 0;
    color: var(--signal-coral-ink);
  }
</style>

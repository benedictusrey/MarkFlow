<script lang="ts">
  // A searchable Markdown cheat sheet. Each example has an Insert button that puts it at the caret.
  import { onMount } from 'svelte';
  import { activeEditor, editorEditable, runEditorCommand } from '../../editor/active';
  import { insertAtCaret } from '../../editor/inserts';
  import type { GuideEntry } from '../../help/guide';
  import { t } from '../../i18n/t';
  import DialogShell from '../DialogShell.svelte';

  interface Props {
    onclose: () => void;
  }
  let { onclose }: Props = $props();

  // The examples are a chunk of their own, fetched when the guide opens.
  let entries: readonly GuideEntry[] = $state([]);
  let ready = $state(false);
  let query = $state('');
  onMount(() => {
    void import('../../help/guide').then((m) => {
      entries = m.GUIDE;
      ready = true;
    });
  });

  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => !q || `${t(`guide.${e.id}.title`)} ${t(`guide.${e.id}.hint`)} ${e.example}`.toLowerCase().includes(q));
  });
  const canInsert = $derived(editorEditable());

  function insert(e: GuideEntry) {
    onclose();
    runEditorCommand(insertAtCaret(e.example));
    activeEditor()?.focus();
  }
</script>

<DialogShell title={t('help.markdownGuide')} titleId="guide-title" wide oncancel={onclose} onconfirm={() => {}}>
  <input type="search" data-default aria-label={t('help.search')} placeholder={t('help.search')} bind:value={query} />
  <div class="scroll">
    {#each shown as e (e.id)}
      <section>
        <div class="text">
          <h3>{t(`guide.${e.id}.title`)}</h3>
          <p>{t(`guide.${e.id}.hint`)}</p>
        </div>
        <pre><code>{e.example}</code></pre>
        <button type="button" disabled={!canInsert} aria-label={t('guide.insert', { name: t(`guide.${e.id}.title`) })} onclick={() => insert(e)}>{t('insert.insert')}</button>
      </section>
    {/each}
    {#if ready && shown.length === 0}
      <p class="none">{t('guide.none')}</p>
    {/if}
  </div>
  <div class="buttons">
    <button type="button" onclick={onclose}>{t('dialog.close')}</button>
  </div>
</DialogShell>

<style>
  input {
    inline-size: 100%;
    box-sizing: border-box;
    margin-block-end: var(--space-4);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .scroll {
    max-block-size: 52vh;
    overflow-y: auto;
    margin-block-end: var(--space-5);
  }
  section {
    display: grid;
    grid-template-columns: 1fr 1.2fr auto;
    align-items: center;
    gap: var(--space-5);
    padding: var(--space-4) 0;
    border-bottom: 1px solid var(--border-subtle);
  }
  h3 {
    margin: 0;
    font-size: var(--text-base);
    font-weight: 600;
  }
  .text p {
    margin: 0;
    color: var(--text-muted);
  }
  pre {
    margin: 0;
    padding: var(--space-3) var(--space-4);
    overflow-x: auto;
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
  }
  section button {
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-primary);
    font: inherit;
    cursor: pointer;
  }
  section button:disabled {
    opacity: 0.5;
  }
  .none {
    color: var(--text-muted);
  }
</style>

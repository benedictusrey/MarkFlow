<script lang="ts">
  import { onMount } from 'svelte';
  import { activeEditor, runEditorCommand } from '../../editor/active';
  import { headingsOf } from '../../editor/headings';
  import { insertHeadingLink } from '../../editor/inserts';
  import { t } from '../../i18n/t';
  import type { Heading } from '../../ipc/api';

  interface Props {
    done: () => void;
  }
  let { done }: Props = $props();

  let list: Heading[] | null = $state(null);
  onMount(() => {
    const ed = activeEditor();
    void (ed ? headingsOf(ed.getText()) : Promise.resolve([])).then(
      (h) => (list = h),
      () => (list = []),
    );
  });

  function pick(h: Heading) {
    done();
    runEditorCommand(insertHeadingLink(h.text, h.slug));
    activeEditor()?.focus();
  }
</script>

<div class="list" role="menu" aria-label={t('insert.linkToHeading')}>
  {#if list === null}
    <p class="note">{t('insert.headingsLoading')}</p>
  {:else if list.length === 0}
    <p class="note">{t('insert.noHeadings')}</p>
  {:else}
    {#each list as h (h.line)}
      <button type="button" role="menuitem" style:padding-inline-start="calc(var(--space-4) + {(h.level - 1) * 12}px)" onclick={() => pick(h)}>{h.text}</button>
    {/each}
  {/if}
</div>

<style>
  .list {
    display: grid;
    min-inline-size: 220px;
    max-inline-size: 360px;
    max-block-size: 320px;
    overflow-y: auto;
  }
  button {
    padding: var(--space-3) var(--space-4);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  button:hover,
  button:focus-visible {
    background: var(--bg-panel);
  }
  .note {
    margin: 0;
    padding: var(--space-3) var(--space-4);
    color: var(--text-muted);
  }
</style>

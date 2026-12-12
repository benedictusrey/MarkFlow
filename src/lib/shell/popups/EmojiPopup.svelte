<script lang="ts">
  import { onMount } from 'svelte';
  import { activeEditor, runEditorCommand } from '../../editor/active';
  import { insertAtCaret } from '../../editor/inserts';
  import { t } from '../../i18n/t';
  // A type only: the list itself is imported when the picker opens.
  type Emoji = import('./emojiData').Emoji;

  interface Props {
    done: () => void;
  }
  let { done }: Props = $props();

  // The list is a chunk of its own, fetched when the picker first opens.
  let search = $state<((query: string) => Emoji[]) | null>(null);
  let query = $state('');
  let box: HTMLInputElement | undefined = $state();
  const MAX = 96;
  const shown = $derived(search ? search(query).slice(0, MAX) : []);

  onMount(() => {
    void import('./emojiData').then((m) => (search = m.searchEmoji));
    queueMicrotask(() => box?.focus());
  });

  function pick(e: Emoji) {
    done();
    runEditorCommand(insertAtCaret(e.char));
    activeEditor()?.focus();
  }
</script>

<div class="emoji">
  <input type="search" aria-label={t('insert.emojiSearch')} placeholder={t('insert.emojiSearch')} bind:this={box} bind:value={query} />
  <div class="grid" role="group" aria-label={t('insert.emoji')}>
    {#each shown as e (e.name)}
      <button type="button" aria-label={e.name} title={e.name} onclick={() => pick(e)}>{e.char}</button>
    {/each}
  </div>
  {#if search && shown.length === 0}
    <p class="none">{t('insert.emojiNone')}</p>
  {/if}
</div>

<style>
  .emoji {
    display: grid;
    gap: var(--space-3);
    inline-size: 312px;
    padding: var(--space-2);
  }
  input {
    padding: var(--space-2) var(--space-3);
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
  .grid {
    display: grid;
    grid-template-columns: repeat(8, 34px);
    gap: 2px;
    max-block-size: 232px;
    overflow-y: auto;
  }
  button {
    block-size: 34px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    font: inherit;
    font-size: 20px;
    cursor: default;
  }
  button:hover,
  button:focus-visible {
    background: var(--bg-panel);
  }
  .none {
    margin: 0;
    color: var(--text-muted);
  }
</style>

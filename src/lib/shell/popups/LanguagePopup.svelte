<script lang="ts">
  // The code block language picker: the names CodeMirror knows, filterable. It fetches the list when it opens.
  import { onMount } from 'svelte';
  import { execute } from '../../commands/registry';
  import { activeEditor } from '../../editor/active';
  import { t } from '../../i18n/t';

  interface Props {
    /** Name the language of the fence at the caret instead of starting a new block. */
    forFence: boolean;
    done: () => void;
  }
  let { forFence, done }: Props = $props();

  let names: string[] | null = $state(null);
  let query = $state('');
  let box: HTMLInputElement | undefined = $state();
  const matches = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return (names ?? []).filter((n) => !q || n.toLowerCase().includes(q)).slice(0, 60);
  });

  onMount(() => {
    void import('@codemirror/language-data').then((m) => (names = [...new Set(m.languages.map((l) => l.name))].sort((a, b) => a.localeCompare(b))));
    queueMicrotask(() => box?.focus());
  });

  /** The word written after the fence: the language's name, lower case, without spaces. */
  const fenceWord = (name: string) => name.toLowerCase().replace(/\s+/g, '-');

  function pick(language: string) {
    done();
    void execute(forFence ? 'code.language' : 'insert.codeBlock', language);
    activeEditor()?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    const root = (e.currentTarget as HTMLElement).closest('.picker');
    const items = [...(root?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[Math.min(items.length - 1, at + 1)]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (at <= 0) box?.focus();
      else items[at - 1]?.focus();
    } else if (e.key === 'Enter' && document.activeElement === box && matches[0]) {
      e.preventDefault();
      pick(fenceWord(matches[0]));
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="picker" {onkeydown}>
  <input type="search" aria-label={t('code.languageSearch')} placeholder={t('code.languageSearch')} bind:this={box} bind:value={query} />
  <div class="list" role="menu" aria-label={t('code.language')}>
    {#if !query.trim()}
      <button type="button" role="menuitem" onclick={() => pick('')}>{t('code.noLanguage')}</button>
    {/if}
    {#each matches as name (name)}
      <button type="button" role="menuitem" onclick={() => pick(fenceWord(name))}>{name}</button>
    {/each}
    {#if names && matches.length === 0}
      <p class="note">{t('code.languageNone')}</p>
    {/if}
  </div>
</div>

<style>
  .picker {
    display: grid;
    gap: var(--space-2);
    inline-size: 240px;
  }
  input {
    margin: var(--space-2) var(--space-2) 0;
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
  .list {
    display: grid;
    max-block-size: 280px;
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

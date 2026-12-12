<script lang="ts">
  // The AI result card (A8): the answer streams in under the text it is about, as a word diff for a rewrite, and
  // nothing touches the document until Accept. It shows the first-use preview, the result, or what went wrong, in
  // plain words. Esc discards. The model lives in ai/assist.svelte.ts; this only draws it.
  import { onMount, untrack } from 'svelte';
  import { execute } from '../commands/registry';
  import { acceptCard, card, copyCard, discardCard, retryCard, sendCard } from '../ai/assist.svelte';
  import { wordDiff, type WordDiff } from '../ai/diff';
  import { failureText } from '../ai/failure';
  import { t } from '../i18n/t';

  /** The card this widget belongs to: a widget that outlived its card (another tab was open) shows nothing. */
  let { id }: { id?: number } = $props();
  let root: HTMLElement | undefined = $state();
  const m = $derived(card.current && (id === undefined || card.current.id === id) ? card.current : null);

  /** While the text streams in, the diff is worked out at most this often (longer texts: less often). */
  const DIFF_EVERY_MS = 120;
  const DIFF_EVERY_LONG_MS = 500;
  const LONG_WORDS = 800;
  let diff = $state.raw<WordDiff | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** How many words the diff on screen was made from: a chunk that finished no new word costs nothing. */
  let diffWords = -1;
  let shown = $state(false);

  const wordsIn = (text: string): number => (text.trim() === '' ? 0 : text.trim().split(/\s+/).length);

  function work(cur: { original: string; text: string }): void {
    diffWords = wordsIn(cur.text);
    diff = cur.text === '' ? null : wordDiff(cur.original, cur.text);
  }

  $effect(() => {
    const cur = card.current;
    if (!cur || cur.mode !== 'replace') {
      diff = null;
      return;
    }
    const { text, status, original } = cur;
    untrack(() => {
      if (status !== 'streaming') {
        clearTimeout(timer);
        timer = undefined;
        work({ original, text });
        return;
      }
      if (timer !== undefined || wordsIn(text) === diffWords) return;
      timer = setTimeout(
        () => {
          timer = undefined;
          const now = card.current;
          if (now && now.mode === 'replace') work(now);
        },
        wordsIn(text) > LONG_WORDS ? DIFF_EVERY_LONG_MS : DIFF_EVERY_MS,
      );
    });
  });

  onMount(() => {
    // Focus comes to the card the first time it opens (not when it is drawn again); Esc gives it back to the writing.
    const cur = card.current;
    if (cur && !cur.focused) {
      cur.focused = true;
      root?.focus();
    }
    // The starting look is on the page before the card is let in, so the change is a transition.
    void root?.offsetWidth;
    shown = true;
    return () => clearTimeout(timer);
  });

  /** What a screen reader hears: the stage, never the tokens. */
  const status = $derived.by(() => {
    if (!m) return '';
    switch (m.status) {
      case 'preview':
        return t('assist.card.sendTitle', { host: m.host });
      case 'waiting':
      case 'streaming':
        return t('assist.card.working');
      case 'done':
        return t('assist.card.ready');
      case 'stale':
        return t('assist.card.stale');
      default:
        return m.failure ? failureText(m.failure) : '';
    }
  });

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      discardCard();
    }
  }
</script>

{#if m}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <section class="card" class:shown role="group" aria-label={t('assist.card.label')} tabindex="-1" bind:this={root} {onkeydown}>
    <header>
      <span class="title">{t(m.titleKey, m.titleArgs)}</span>
      {#if m.status === 'waiting' || m.status === 'streaming'}
        <span class="working">{t('assist.card.working')}</span>
      {/if}
    </header>
    <div class="sr" role="status" aria-live="polite">{status}</div>

    {#if m.status === 'preview'}
      <p class="note"><strong>{t('assist.card.sendTitle', { host: m.host })}</strong> {t('assist.card.sendBody', { host: m.host })}</p>
      <pre class="payload" aria-label={t('assist.card.sendTitle', { host: m.host })}>{m.preview}</pre>
      <div class="buttons">
        <button type="button" class="primary" onclick={() => void sendCard()}>{t('assist.card.send')}</button>
        <button type="button" onclick={() => discardCard()}>{t('assist.card.cancel')}</button>
      </div>
    {:else}
      {#if m.status === 'error' && m.failure}
        <p class="note error">{failureText(m.failure)}</p>
      {:else if m.status === 'stale'}
        <p class="note error">{t('assist.card.stale')}</p>
      {:else if m.text !== ''}
        <div class="out" class:insert={m.mode === 'insertAt'}>
          {#if m.mode === 'replace' && diff && !diff.plain}
            {#each diff.parts as part, i (i)}
              {#if part.kind === 'del'}<del class="del" title={t('assist.card.removed')}>{part.text}</del>{:else if part.kind === 'add'}<ins class="add" title={t('assist.card.added')}>{part.text}</ins>{:else}<span>{part.text}</span>{/if}
            {/each}
          {:else if m.mode === 'insertAt'}
            <ins class="add">{m.text}</ins>
          {:else}
            {m.text}
          {/if}
        </div>
      {/if}
      <div class="buttons">
        {#if m.status === 'done'}
          {#if m.mode === 'below'}
            <button type="button" class="primary" onclick={() => acceptCard()}>{t('assist.card.insertBelow')}</button>
            <button type="button" onclick={() => void copyCard()}>{t('assist.card.copy')}</button>
          {:else}
            <button type="button" class="primary" onclick={() => acceptCard()}>{m.mode === 'insertAt' ? t('assist.card.insert') : t('assist.card.accept')}</button>
          {/if}
        {/if}
        {#if m.status === 'error' && (m.failure?.kind === 'unauthorized' || m.failure?.kind === 'setup' || m.failure?.kind === 'changed')}
          <button type="button" onclick={() => void execute('assist.manageProviders')}>{t('assist.card.openProviders')}</button>
        {/if}
        {#if m.status === 'done' || m.status === 'error' || m.status === 'stale'}
          <button type="button" onclick={() => void retryCard()}>{t('assist.card.retry')}</button>
        {/if}
        <button type="button" onclick={() => discardCard()}>{t('assist.card.discard')}</button>
      </div>
    {/if}
  </section>
{/if}

<style>
  .card {
    box-sizing: border-box;
    max-inline-size: 72ch;
    padding: var(--space-5);
    background: var(--bg-elevated);
    color: var(--text-primary);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-menu);
    box-shadow: var(--shadow-popover);
    font-family: var(--font-ui);
    font-size: var(--text-base);
    line-height: var(--leading-ui);
    transform-origin: top left;
    opacity: 0;
    transform: scale(0.98);
    transition:
      opacity var(--motion-base) var(--ease-enter),
      transform var(--motion-base) var(--ease-enter);
  }
  .card.shown {
    opacity: 1;
    transform: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .card {
      opacity: 1;
      transform: none;
      transition: none;
    }
  }
  header {
    display: flex;
    gap: var(--space-4);
    align-items: baseline;
    margin-block-end: var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .title {
    font-weight: 600;
  }
  .note {
    margin: 0 0 var(--space-4);
  }
  .note.error {
    padding-inline-start: var(--space-4);
    border-inline-start: 3px solid var(--signal-coral);
  }
  .payload,
  .out {
    margin: 0 0 var(--space-4);
    padding: var(--space-4);
    max-block-size: 240px;
    overflow: auto;
    background: var(--bg-panel);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-control);
    font-family: var(--font-writing);
    font-size: var(--text-md);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .payload {
    font-family: var(--font-code);
    font-size: var(--text-sm);
  }
  /* Colour is never the only cue: a deletion is struck through, an insertion underlined. */
  .del {
    color: var(--signal-coral-ink);
    text-decoration: line-through;
  }
  .add {
    color: var(--signal-teal-ink);
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  button {
    padding: var(--space-2) var(--space-5);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-primary);
    font: inherit;
    cursor: default;
    transition: opacity var(--motion-fast);
  }
  button:hover {
    opacity: 0.8;
  }
  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--text-on-accent);
  }
  button:focus-visible,
  .card:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .sr {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>

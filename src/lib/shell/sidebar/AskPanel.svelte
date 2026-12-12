<script lang="ts">
  // Ask about this document: one question, one answer, nothing kept. The answer is drawn as text from pieces (ai/answer.ts),
  // never as markup; a heading it points at is a link that jumps there.
  import { onMount } from 'svelte';
  import { parseAnswer } from '../../ai/answer';
  import { ask, clearAsk, currentHeadings, jumpToHeading, sendAsk, stopAsk, submitAsk } from '../../ai/ask.svelte';
  import { failureText } from '../../ai/failure';
  import { execute } from '../../commands/registry';
  import { t } from '../../i18n/t';
  import { sidebar } from '../../state/sidebar.svelte';

  let input: HTMLTextAreaElement | undefined = $state();
  let question = $state(ask.question);

  const busy = $derived(ask.status === 'waiting' || ask.status === 'streaming');
  const blocks = $derived(ask.answer === '' ? [] : parseAnswer(ask.answer, currentHeadings()));
  /** What a screen reader hears: the stage or the note, never the words of the answer as they stream. */
  const status = $derived(
    ask.notice !== ''
      ? ask.notice
      : ask.status === 'waiting' || ask.status === 'streaming'
        ? t('assist.ask.working')
        : ask.status === 'done'
          ? t('assist.ask.ready')
          : ask.status === 'error' && ask.failure
            ? failureText(ask.failure)
            : '',
  );

  onMount(() => {
    // Opened by the Ask command: the keys go to the question.
    if (sidebar.pending === 'assist') {
      sidebar.pending = null;
      input?.focus();
    }
  });
  $effect(() => {
    void sidebar.focusToken;
    if (sidebar.focusPanel === 'assist' && sidebar.pending === 'assist') {
      sidebar.pending = null;
      input?.focus();
    }
  });

  function submit(): void {
    void submitAsk(question);
  }
  function onkeydown(e: KeyboardEvent): void {
    // Enter asks; Shift+Enter is a new line.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  }
</script>

<div class="ask">
  <label for="ask-question">{t('assist.ask.question')}</label>
  <textarea id="ask-question" rows="3" bind:this={input} bind:value={question} placeholder={t('assist.ask.placeholder')} {onkeydown}></textarea>
  <div class="row">
    {#if busy}
      <button type="button" onclick={() => stopAsk()}>{t('assist.ask.stop')}</button>
    {:else}
      <button type="button" class="primary" onclick={submit}>{t('assist.ask.submit')}</button>
    {/if}
    {#if ask.status !== 'idle' || question !== ''}
      <button
        type="button"
        onclick={() => {
          clearAsk();
          question = '';
          input?.focus();
        }}>{t('assist.ask.clear')}</button
      >
    {/if}
  </div>
  <div class="status" role="status" aria-live="polite">{status}</div>

  {#if ask.status === 'preview'}
    <p class="note"><strong>{t('assist.card.sendTitle', { host: ask.host })}</strong> {t('assist.card.sendBody', { host: ask.host })}</p>
    <pre class="payload" aria-label={t('assist.card.sendTitle', { host: ask.host })}>{ask.preview}</pre>
    <div class="row">
      <button type="button" class="primary" onclick={() => void sendAsk()}>{t('assist.card.send')}</button>
      <button type="button" onclick={() => stopAsk()}>{t('assist.card.cancel')}</button>
    </div>
  {:else if ask.status === 'error' && ask.failure}
    <p class="note error">{failureText(ask.failure)}</p>
    {#if ask.failure.kind === 'unauthorized' || ask.failure.kind === 'setup' || ask.failure.kind === 'changed'}
      <button type="button" onclick={() => void execute('assist.manageProviders')}>{t('assist.card.openProviders')}</button>
    {/if}
  {:else if blocks.length > 0}
    <div class="answer">
      {#each blocks as b, i (i)}
        <p class:li={b.kind === 'li'} class:heading={b.kind === 'heading'}>
          {#if b.marker}<span class="marker" aria-hidden="true">{b.marker}</span>{/if}
          <span class="body"
            >{#each b.segs as s, j (j)}{#if s.cite}<a href="#{s.cite}" onclick={(e) => { e.preventDefault(); jumpToHeading(s.cite!); }}>{s.text}</a>{:else if s.code}<code>{s.text}</code>{:else if s.bold}<strong>{s.text}</strong>{:else if s.italic}<em>{s.text}</em>{:else}{s.text}{/if}{/each}</span
          >
        </p>
      {/each}
    </div>
  {:else if ask.status === 'idle' && ask.notice === ''}
    <p class="empty">{t('assist.ask.empty')}</p>
  {/if}
</div>

<style>
  .ask {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    min-block-size: 0;
    overflow: auto;
  }
  label {
    font-weight: 600;
  }
  textarea {
    resize: vertical;
    padding: var(--space-3) var(--space-4);
    background: var(--bg-editor);
    color: var(--text-primary);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    font: inherit;
  }
  .row {
    display: flex;
    gap: var(--space-3);
    flex-wrap: wrap;
  }
  button {
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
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
  textarea:focus-visible,
  a:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .status:empty {
    display: none;
  }
  .status,
  .empty {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .note {
    margin: 0;
  }
  .note.error {
    padding-inline-start: var(--space-4);
    border-inline-start: 3px solid var(--signal-coral);
  }
  .payload {
    margin: 0;
    max-block-size: 200px;
    overflow: auto;
    padding: var(--space-3);
    background: var(--bg-editor);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-control);
    font-family: var(--font-code);
    font-size: var(--text-xs);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .answer p {
    margin: 0 0 var(--space-3);
    overflow-wrap: anywhere;
  }
  .answer .heading {
    font-weight: 600;
  }
  .answer .li {
    display: flex;
    gap: var(--space-3);
  }
  .marker {
    flex: none;
    color: var(--text-muted);
  }
  a {
    color: var(--accent);
    text-decoration: underline;
  }
  code {
    font-family: var(--font-code);
    font-size: 0.9em;
  }
</style>

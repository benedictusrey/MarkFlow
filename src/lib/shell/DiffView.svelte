<script lang="ts">
  // A line diff: added and removed lines are tinted and also carry a + or − in the gutter.
  import { t } from '../i18n/t';
  import type { DiffLine } from '../ipc/api';

  interface Props {
    lines: DiffLine[];
    label?: string;
  }
  let { lines, label = t('compare.label') }: Props = $props();

  const mark = { same: '', add: '+', del: '−' } as const;
  const word = { same: 'compare.same', add: 'compare.added', del: 'compare.removed' } as const;
</script>

<!-- A scrollable region has to be reachable from the keyboard. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="diff" role="group" aria-label={label} tabindex="0">
  {#each lines as line, i (i)}
    <div class="row {line.kind}">
      <span class="gutter" aria-hidden="true">{mark[line.kind]}</span>
      {#if line.kind !== 'same'}<span class="sr-only">{t(word[line.kind])}: </span>{/if}
      <span class="text">{line.text}</span>
    </div>
  {/each}
</div>

<style>
  .diff {
    max-height: 50vh;
    overflow: auto;
    margin: 0 0 var(--space-6);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
  }
  .row {
    display: flex;
    min-width: max-content;
  }
  .gutter {
    flex: none;
    width: var(--space-8);
    text-align: center;
    color: var(--text-muted);
    user-select: none;
  }
  .text {
    flex: 1;
    padding-right: var(--space-5);
    white-space: pre;
  }
  /* The tint is a second cue; the gutter mark is the first. */
  .row.add {
    background: color-mix(in srgb, var(--signal-teal) 18%, transparent);
  }
  .row.add .gutter {
    color: var(--signal-teal-ink);
  }
  .row.del {
    background: color-mix(in srgb, var(--signal-coral) 18%, transparent);
  }
  .row.del .gutter {
    color: var(--signal-coral-ink);
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>

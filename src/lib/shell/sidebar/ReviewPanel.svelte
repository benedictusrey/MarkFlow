<script lang="ts">
  // The Review pane (A7 rule 9): every suggestion in the document, by kind, so nothing is only reachable by hovering.
  // A click or Enter jumps to it; the button beside each opens the same menu as Ctrl+. does. Rules ignored in this
  // document are listed at the bottom with a way to turn them back on.
  import { onMount, tick, untrack } from 'svelte';
  import { activeEditor } from '../../editor/active';
  import { revealDiagnostic, type DiagItem } from '../../editor/diagnostics';
  import { t } from '../../i18n/t';
  import { turnRuleBackOnInDocument } from '../../suggest/actions';
  import { ignores } from '../../suggest/engine.svelte';
  import { openQuickFixAt } from '../../suggest/quickfix.svelte';
  import { review, startReview } from '../../suggest/review.svelte';
  import { DIAG_KINDS, type DiagKind } from '../../suggest/types';
  import { settings } from '../../state/settings.svelte';
  import { sidebar } from '../../state/sidebar.svelte';
  import Icon from '../Icon.svelte';

  let root: HTMLElement | undefined = $state();
  let ignoredVersion = $state(0);

  onMount(() => {
    startReview();
    return ignores.subscribe(() => ignoredVersion++);
  });

  const groups = $derived(DIAG_KINDS.map((kind) => ({ kind, items: review.items.filter((d) => d.kind === kind) })).filter((g) => g.items.length > 0));
  const off = $derived(settings.suggestions.intensity === 'off');
  const ignored = $derived.by(() => {
    void ignoredVersion;
    return review.docId ? [...ignores.rules(review.docId)].sort() : [];
  });

  const excerpt = (d: DiagItem): string => {
    const view = activeEditor()?.view;
    if (!view || d.to > view.state.doc.length) return '';
    const text = view.state.sliceDoc(d.from, Math.min(d.to, d.from + 40)).replace(/\s+/g, ' ').trim();
    return text;
  };

  function jump(d: DiagItem): void {
    const ed = activeEditor();
    if (!ed) return;
    revealDiagnostic(ed.view, d);
    ed.focus();
  }

  const rows = () => [...(root?.querySelectorAll<HTMLButtonElement>('button.row') ?? [])];

  function onkeydown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    if (!target.classList.contains('row')) return;
    const all = rows();
    const at = all.indexOf(target as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? Math.min(all.length - 1, at + 1) : e.key === 'ArrowUp' ? Math.max(0, at - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    all[next]?.focus();
  }

  // Keys move into the list when the command asked for the Review pane (also when it was still loading).
  $effect(() => {
    void sidebar.focusToken;
    untrack(() => {
      if (sidebar.pending !== 'review') return;
      sidebar.pending = null;
      void tick().then(() => (rows()[0] ?? root?.querySelector<HTMLElement>('.ignored button'))?.focus());
    });
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="review" bind:this={root} {onkeydown}>
  {#if off}
    <p class="note">{t('suggest.review.off')}</p>
  {:else if groups.length === 0}
    <p class="note">{t('suggest.review.empty')}</p>
  {:else}
    <div role="group" aria-label={t('suggest.review.label')}>
      {#each groups as g (g.kind)}
        <section>
          <h3>{t(`suggest.kind.${g.kind as DiagKind}`)} <span class="count">{g.items.length}</span></h3>
          <ul>
            {#each g.items as d (d.id)}
              <li class={`kind-${d.kind}`}>
                <button type="button" class="row" onclick={() => jump(d)}>
                  <span class="line">{t('suggest.review.line', { line: d.line })}</span>
                  <span class="text">
                    <span class="excerpt">{excerpt(d)}</span>
                    <span class="message">{d.message}</span>
                  </span>
                </button>
                <button type="button" class="more" aria-haspopup="menu" aria-label={t('suggest.review.actions')} title={t('suggest.review.actions')} onclick={(e) => openQuickFixAt(activeEditor()!.view, d.id, e.currentTarget)}>
                  <Icon name="chevron-down" size={14} />
                </button>
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>
  {/if}
  {#if ignored.length > 0}
    <section class="ignored">
      <h3>{t('suggest.review.ignored')}</h3>
      <ul>
        {#each ignored as rule (rule)}
          <li>
            <span class="rule">{rule}</span>
            <button type="button" class="back" onclick={() => void turnRuleBackOnInDocument(review.docId, rule)}>{t('suggest.review.turnBackOn')}</button>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  .review {
    block-size: 100%;
    overflow: auto;
    padding-block: var(--space-2);
  }
  .note {
    margin: 0;
    padding: var(--space-5);
    color: var(--text-muted);
  }
  h3 {
    margin: 0;
    padding: var(--space-4) var(--space-5) var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .count {
    font-weight: 400;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: stretch;
    border-inline-start: 2px solid transparent;
  }
  li.kind-spelling {
    border-inline-start-color: var(--signal-coral);
  }
  li.kind-style {
    border-inline-start-color: var(--signal-teal);
  }
  li.kind-hygiene {
    border-inline-start-color: var(--border-subtle);
  }
  .row {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    flex: 1;
    min-inline-size: 0;
    padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
    border: 0;
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .row:hover,
  .more:hover {
    background: var(--bg-elevated);
  }
  .line {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .text {
    display: grid;
    min-inline-size: 0;
  }
  .excerpt,
  .message {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .message {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .more {
    flex: none;
    display: grid;
    place-items: center;
    inline-size: 28px;
    border: 0;
    background: transparent;
    color: var(--text-muted);
    cursor: default;
  }
  .row:focus-visible,
  .more:focus-visible,
  .back:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .ignored li {
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-4) var(--space-2) var(--space-5);
  }
  .rule {
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .back {
    flex: none;
    padding: var(--space-2) var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--accent);
    font: inherit;
    font-size: var(--text-sm);
    cursor: default;
  }
  .back:hover {
    background: var(--bg-elevated);
  }
</style>

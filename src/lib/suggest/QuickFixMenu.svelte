<script lang="ts">
  // The quick-fix menu (A7 rule 5): the fixes of one diagnostic, fix all of its kind, ignore it once, ignore the
  // rule in this document, turn off the rule or the kind. It opens only when asked (Ctrl+., the lightbulb, a Review
  // row), takes the arrow keys, and Esc gives the keys back. Popover does the placing, the motion and the Esc.
  import { onMount } from 'svelte';
  import { activeEditor } from '../editor/active';
  import { fixableCount, findDiagnostic, type DiagItem } from '../editor/diagnostics';
  import { t } from '../i18n/t';
  import Popover from '../shell/Popover.svelte';
  import { addWordToDictionary, fix, fixAllOfKind, ignoreRuleInDocument, ignoreThisOnce, setKindEnabled, turnOffRule } from './actions';
  import { hideSurface, showSurface, type Surface } from './surfaces';

  interface Props {
    /** Where the menu opens under. */
    anchor: HTMLElement;
    /** The diagnostic. */
    id: number;
    onclose: () => void;
  }
  let { anchor, id, onclose }: Props = $props();

  // The diagnostic as it is when the menu opens; the menu is about this one and does not follow the text.
  const view = activeEditor()?.view;
  // svelte-ignore state_referenced_locally
  const diagId = id;
  const diag: DiagItem | null = view ? findDiagnostic(view.state, diagId) : null;
  const same = diag && view ? fixableCount(view.state, diag.kind) : 0;
  const kindName = diag ? t(`suggest.kindLower.${diag.kind}`) : '';
  const docId = activeEditor()?.docId ?? '';
  const word = diag && view && diag.rule === 'spelling.misspelled' ? view.state.doc.sliceString(diag.from, diag.to) : '';

  // Another surface taking over (a completion popover) closes the menu at once.
  const surface: Surface = { kind: 'quickfix', dismiss: () => onclose() };
  onMount(() => {
    showSurface(surface);
    return () => hideSurface(surface);
  });

  /** Run an action and leave; the keys go back to the editor when the menu closes. */
  const run = (action: () => unknown, close: (restoreFocus?: boolean) => void) => () => {
    close(false);
    void action();
    activeEditor()?.focus();
  };
</script>

{#if diag}
  <Popover {anchor} role="menu" label={t('suggest.menu.label')} placement="below" {onclose}>
    {#snippet children(close)}
      <p class="message">{diag.message}</p>
      {#each diag.fixes as f, i (f.label + i)}
        <button type="button" role="menuitem" class="entry" onclick={run(() => fix(diagId, i), close)}>{f.label}</button>
      {/each}
      {#if word}
        <button type="button" role="menuitem" class="entry" onclick={run(() => addWordToDictionary(word), close)}>{t('suggest.menu.addWord')}</button>
      {/if}
      {#if same > 1}
        <button type="button" role="menuitem" class="entry" onclick={run(() => fixAllOfKind(diag.kind), close)}>{t('suggest.menu.fixAll', { kind: kindName, count: same })}</button>
      {/if}
      <button type="button" role="menuitem" class="entry" onclick={run(() => ignoreThisOnce(diagId), close)}>{t('suggest.menu.ignoreOnce')}</button>
      <button type="button" role="menuitem" class="entry" onclick={run(() => ignoreRuleInDocument(docId, diag.rule), close)}>{t('suggest.menu.ignoreRule')}</button>
      <button type="button" role="menuitem" class="entry" onclick={run(() => turnOffRule(diag.rule), close)}>{t('suggest.menu.turnOffRule')}</button>
      <button type="button" role="menuitem" class="entry" onclick={run(() => setKindEnabled(diag.kind, false), close)}>{t('suggest.menu.turnOffKind', { kind: kindName })}</button>
    {/snippet}
  </Popover>
{/if}

<style>
  .message {
    max-inline-size: 320px;
    margin: 0;
    padding: var(--space-3) var(--space-4) var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-sm);
    border-block-end: 1px solid var(--border-subtle);
    margin-block-end: var(--space-2);
  }
  .entry {
    display: block;
    inline-size: 100%;
    padding: var(--space-3) var(--space-5) var(--space-3) var(--space-4);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    white-space: nowrap;
    cursor: default;
  }
  .entry:hover,
  .entry:focus-visible {
    background: var(--bg-panel);
  }
  .entry:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
</style>

<script lang="ts">
  // Go to line, as an inline bar under the tabs: a number, Enter to go, Esc to leave.
  import { onMount } from 'svelte';
  import { activeEditor } from '../editor/active';
  import { goToLine } from '../editor/goto';
  import { t } from '../i18n/t';
  import { ui } from '../state/ui.svelte';

  let input: HTMLInputElement;
  let value = $state('');
  const lines = $derived(activeEditor()?.view.state.doc.lines ?? 1);

  onMount(() => {
    input.focus();
    input.select();
  });

  function close() {
    ui.gotoLine = false;
    activeEditor()?.focus();
  }

  function go() {
    const n = Number.parseInt(value, 10);
    const ed = activeEditor();
    if (!Number.isFinite(n) || !ed) return;
    goToLine(ed.view, n);
    close();
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      go();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }
</script>

<div class="bar" role="group" aria-label={t('goto.title')}>
  <label for="goto-line">{t('goto.title')}</label>
  <input
    id="goto-line"
    type="number"
    min="1"
    max={lines}
    step="1"
    inputmode="numeric"
    aria-label={t('goto.label')}
    placeholder={t('goto.placeholder', { n: lines })}
    bind:this={input}
    bind:value
    {onkeydown}
  />
  <div class="actions">
    <button type="button" onclick={go}>{t('goto.go')}</button>
    <button type="button" onclick={close}>{t('dialog.cancel')}</button>
  </div>
</div>

<style>
  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    padding: var(--space-3) var(--space-5);
    background: var(--bg-panel);
    border-bottom: 1px solid var(--border-subtle);
    border-inline-start: 3px solid var(--accent);
    color: var(--text-primary);
    font-size: var(--text-base);
    animation: bar-in var(--motion-base) var(--ease-enter);
  }
  label {
    color: var(--text-muted);
  }
  input {
    inline-size: 120px;
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  .actions {
    display: flex;
    gap: var(--space-2);
  }
  button {
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    cursor: pointer;
  }
  button:hover {
    opacity: 0.8;
  }
  button:active {
    opacity: 0.65;
  }
  @keyframes bar-in {
    from {
      opacity: 0;
    }
  }
</style>

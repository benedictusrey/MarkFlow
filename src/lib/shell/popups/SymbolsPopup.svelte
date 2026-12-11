<script lang="ts">
  import { activeEditor, runEditorCommand } from '../../editor/active';
  import { insertAtCaret } from '../../editor/inserts';
  import { t } from '../../i18n/t';
  import { SYMBOLS } from './symbols';

  interface Props {
    done: () => void;
  }
  let { done }: Props = $props();

  function pick(char: string) {
    done();
    runEditorCommand(insertAtCaret(char));
    activeEditor()?.focus();
  }
</script>

<div class="grid" role="group" aria-label={t('insert.symbol')}>
  {#each SYMBOLS as [id, char] (id)}
    <button type="button" aria-label={t(`symbol.${id}`)} title={t(`symbol.${id}`)} onclick={() => pick(char)}>{char}</button>
  {/each}
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(8, 32px);
    gap: 2px;
    padding: var(--space-2);
  }
  button {
    block-size: 32px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-lg);
    cursor: default;
  }
  button:hover,
  button:focus-visible {
    background: var(--bg-panel);
  }
</style>

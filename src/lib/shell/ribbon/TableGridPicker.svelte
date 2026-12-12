<script lang="ts">
  // Insert > Table: an 8 by 10 grid. The label reads "columns × rows", and the rows count the header: 3 × 4 is a
  // header and three body rows. Arrow keys extend and shrink the selection, Enter inserts.
  import { execute } from '../../commands/registry';
  import { t } from '../../i18n/t';
  import Icon from '../Icon.svelte';

  const COLS = 8;
  const ROWS = 10;

  interface Props {
    onclose: () => void;
  }
  let { onclose }: Props = $props();

  let cols = $state(3);
  let rows = $state(3);
  let grid: HTMLDivElement | undefined = $state();

  // After the popover around it has taken the focus for itself.
  $effect(() => {
    queueMicrotask(() => grid?.focus({ preventScroll: true }));
  });

  const clamp = (n: number, max: number) => Math.min(max, Math.max(1, n));

  function insert(r = rows, c = cols) {
    onclose();
    void execute('insert.table', { rows: r, cols: c });
  }

  function onkeydown(e: KeyboardEvent) {
    const step: Record<string, () => void> = {
      ArrowRight: () => (cols = clamp(cols + 1, COLS)),
      ArrowLeft: () => (cols = clamp(cols - 1, COLS)),
      ArrowDown: () => (rows = clamp(rows + 1, ROWS)),
      ArrowUp: () => (rows = clamp(rows - 1, ROWS)),
    };
    if (e.key === 'Enter') {
      e.preventDefault();
      insert();
    } else if (step[e.key]) {
      e.preventDefault();
      step[e.key]!();
    }
  }
</script>

<div class="picker">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="grid" role="grid" tabindex="0" aria-label={t('insert.tableSize')} bind:this={grid} {onkeydown}>
    {#each { length: ROWS } as _, r (r)}
      <div class="row" role="row">
        {#each { length: COLS } as _c, c (c)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus, a11y_mouse_events_have_key_events (the grid itself takes the keyboard) -->
          <div
            class="cell"
            class:on={r < rows && c < cols}
            role="gridcell"
            aria-selected={r < rows && c < cols}
            data-row={r + 1}
            data-col={c + 1}
            onmouseover={() => {
              rows = r + 1;
              cols = c + 1;
            }}
            onclick={() => insert(r + 1, c + 1)}
          ></div>
        {/each}
      </div>
    {/each}
  </div>
  <div class="label" role="status" aria-live="polite">{cols} × {rows}</div>
  <button type="button" class="more" onclick={() => { onclose(); void execute('insert.tableFromClipboard'); }}>
    <Icon name="file-spreadsheet" size={16} />
    {t('insert.tableFromClipboard')}
  </button>
</div>

<style>
  .picker {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-3);
  }
  .grid {
    display: grid;
    gap: 2px;
    outline: none;
  }
  .grid:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .row {
    display: grid;
    grid-template-columns: repeat(8, 18px);
    gap: 2px;
  }
  .cell {
    block-size: 14px;
    border: 1px solid var(--border-control);
    border-radius: 2px;
    background: var(--bg-editor);
  }
  .cell.on {
    background: color-mix(in srgb, var(--accent) 35%, transparent);
    border-color: var(--accent);
  }
  .label {
    color: var(--text-muted);
    text-align: center;
    font-size: var(--text-sm);
  }
  .more {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    cursor: default;
  }
  .more:hover,
  .more:focus-visible {
    background: var(--bg-panel);
  }
</style>

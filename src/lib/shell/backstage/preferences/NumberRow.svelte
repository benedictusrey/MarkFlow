<script lang="ts">
  // A number setting with limits. A value outside them is not written; the box goes back to the setting.
  interface Props {
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    unit?: string;
    onchange: (value: number) => void;
  }
  let { label, value, min, max, step, unit, onchange }: Props = $props();

  function commit(input: HTMLInputElement) {
    const n = Number(input.value);
    if (input.value.trim() === '' || !Number.isFinite(n) || n < min || n > max) {
      input.value = String(value);
      return;
    }
    if (n !== value) onchange(n);
  }
</script>

<label class="row">
  <span>{label}</span>
  <span class="field">
    <input type="number" {min} {max} {step} {value} onchange={(e) => commit(e.currentTarget)} />
    {#if unit}<span class="unit">{unit}</span>{/if}
  </span>
</label>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-6);
    min-block-size: 48px;
    padding-block: var(--space-4);
  }
  .field {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  input {
    inline-size: 84px;
    block-size: 32px;
    padding: 0 var(--space-4);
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
  .unit {
    color: var(--text-muted);
  }
</style>

<script lang="ts">
  // A setting that is on or off. It writes as soon as it is changed.
  interface Props {
    label: string;
    hint?: string;
    checked: boolean;
    /** Shown but not changeable; the hint says why. */
    disabled?: boolean;
    onchange: (on: boolean) => void;
  }
  let { label, hint, checked, disabled = false, onchange }: Props = $props();
</script>

<label class="row">
  <input type="checkbox" {checked} {disabled} onchange={(e) => onchange(e.currentTarget.checked)} />
  <span class="text">
    <span>{label}</span>
    {#if hint}<span class="hint">{hint}</span>{/if}
  </span>
</label>

<style>
  .row {
    display: flex;
    align-items: flex-start;
    gap: var(--space-5);
    padding: var(--space-3) 0;
  }
  input {
    flex: none;
    inline-size: 16px;
    block-size: 16px;
    margin: 2px 0 0;
    accent-color: var(--accent);
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .text {
    display: grid;
  }
  .hint {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .row:has(input:disabled) .text > :first-child {
    color: var(--text-muted);
  }
</style>

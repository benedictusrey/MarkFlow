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
  <span class="text">
    <span>{label}</span>
    {#if hint}<span class="hint">{hint}</span>{/if}
  </span>
  <input type="checkbox" {checked} {disabled} onchange={(e) => onchange(e.currentTarget.checked)} />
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
  /* A real checkbox drawn as a switch: the knob slides, and its place says on or off without the colour. */
  input {
    appearance: none;
    position: relative;
    flex: none;
    inline-size: 40px;
    block-size: 20px;
    margin: 0;
    border: 1px solid var(--border-control);
    border-radius: 10px;
    background: var(--bg-editor);
  }
  input::before {
    content: '';
    position: absolute;
    inset-block-start: 3px;
    inset-inline-start: 3px;
    inline-size: 12px;
    block-size: 12px;
    border-radius: 50%;
    background: var(--text-muted);
    transition: transform var(--motion-base) var(--ease-enter);
  }
  input:hover:not(:disabled) {
    border-color: var(--text-muted);
  }
  input:checked {
    border-color: var(--accent);
    background: var(--accent);
  }
  input:checked::before {
    background: var(--text-on-accent);
    transform: translateX(20px);
  }
  input:disabled {
    background: transparent;
    opacity: 0.6;
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .text {
    display: grid;
    min-inline-size: 0;
  }
  .hint {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .row:has(input:disabled) .text > :first-child {
    color: var(--text-muted);
  }
</style>

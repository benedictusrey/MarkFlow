<script lang="ts" generics="T extends string">
  // A setting with a few named values, shown as a group of radio buttons.
  interface Props {
    label: string;
    value: T;
    options: Array<{ value: T; label: string }>;
    onchange: (value: T) => void;
  }
  let { label, value, options, onchange }: Props = $props();
  const name = `choice-${Math.random().toString(36).slice(2)}`;
</script>

<fieldset>
  <legend>{label}</legend>
  <div class="options">
    {#each options as o (o.value)}
      <label>
        <input type="radio" {name} value={o.value} checked={value === o.value} onchange={() => onchange(o.value)} />
        {o.label}
      </label>
    {/each}
  </div>
</fieldset>

<style>
  fieldset {
    margin: 0;
    padding: var(--space-3) 0;
    border: 0;
  }
  legend {
    padding: 0;
    margin-block-end: var(--space-3);
  }
  .options {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3) var(--space-8);
  }
  label {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  input {
    accent-color: var(--accent);
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>

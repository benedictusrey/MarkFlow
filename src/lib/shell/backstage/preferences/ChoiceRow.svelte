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
        <span>{o.label}</span>
      </label>
    {/each}
  </div>
</fieldset>

<style>
  fieldset {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4) var(--space-6);
    min-inline-size: 0;
    min-block-size: 48px;
    margin: 0;
    padding-block: var(--space-4);
    border: 0;
  }
  /* A floated legend takes part in the row like any other child. */
  legend {
    float: inline-start;
    padding: 0;
  }
  .options {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-menu);
    background: var(--bg-editor);
  }
  label {
    position: relative;
    display: grid;
    place-items: center;
    min-block-size: 26px;
    padding: 0 var(--space-5);
    border-radius: var(--radius-control);
    color: var(--text-muted);
  }
  label:hover {
    color: var(--text-primary);
  }
  label:has(input:checked) {
    background: color-mix(in srgb, var(--accent) 22%, var(--bg-elevated));
    color: var(--text-primary);
    font-weight: 600;
  }
  label:has(input:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  /* The radio is there for the keyboard and screen readers, over its whole segment. */
  input {
    appearance: none;
    position: absolute;
    inset: 0;
    margin: 0;
    outline: none;
  }
</style>

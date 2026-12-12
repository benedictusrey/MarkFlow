<script lang="ts">
  // A bar under the tabs that asks for one or two short values (an image address, alt text, a link). Enter
  // confirms when the values are valid, otherwise it says what is wrong and stays; Escape leaves.
  import { onMount } from 'svelte';
  import { activeEditor } from '../editor/active';
  import { t } from '../i18n/t';
  import { ui } from '../state/ui.svelte';

  const spec = $derived(ui.inputBar);
  let values = $state<Record<string, string>>({});
  let problem = $state<string | null>(null);
  let root: HTMLDivElement | undefined = $state();
  let seen: unknown = null;

  // A new bar starts from its own initial values, and the first field takes the focus.
  $effect(() => {
    if (spec && spec !== seen) {
      seen = spec;
      values = Object.fromEntries(spec.fields.map((f) => [f.id, f.value]));
      problem = null;
      queueMicrotask(() => {
        const first = root?.querySelector<HTMLInputElement>('input');
        first?.focus();
        first?.select();
      });
    }
  });
  onMount(() => {
    const first = root?.querySelector<HTMLInputElement>('input');
    first?.focus();
  });

  function close() {
    ui.inputBar = null;
    activeEditor()?.focus();
  }

  async function submit() {
    const s = spec;
    if (!s) return;
    const message = s.validate?.(values) ?? null;
    if (message) {
      problem = message;
      return;
    }
    const copy = { ...values };
    close();
    await s.submit(copy);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }
</script>

{#if spec}
  <div class="bar" role="group" aria-label={spec.title} bind:this={root}>
    {#each spec.fields as f (f.id)}
      <label>
        <span>{f.label}</span>
        <input
          type="text"
          placeholder={f.placeholder}
          value={values[f.id] ?? f.value}
          oninput={(e) => {
            values[f.id] = e.currentTarget.value;
            problem = null;
          }}
          {onkeydown}
        />
      </label>
    {/each}
    {#if problem}
      <p class="problem" role="alert">{problem}</p>
    {/if}
    <div class="actions">
      <button type="button" onclick={() => void submit()}>{spec.submitLabel}</button>
      <button type="button" onclick={close}>{t('dialog.cancel')}</button>
    </div>
  </div>
{/if}

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-5);
    background: var(--bg-panel);
    border-bottom: 1px solid var(--border-subtle);
    font-size: var(--text-base);
  }
  label {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    color: var(--text-muted);
  }
  input {
    min-inline-size: 240px;
    padding: var(--space-2) var(--space-3);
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
  .problem {
    margin: 0;
    color: var(--signal-coral-ink);
  }
  .actions {
    display: flex;
    gap: var(--space-2);
    margin-inline-start: auto;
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
    opacity: 0.85;
  }
</style>

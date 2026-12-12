<script lang="ts">
  // A colour chosen two ways that stay in step: the system colour input and the hex written out. Text that is not a
  // colour is flagged and the last good colour stays.
  import { untrack } from 'svelte';
  import { t } from '../i18n/t';

  interface Props {
    value: string;
    label: string;
    hexLabel: string;
    onchange: () => void;
  }
  let { value = $bindable(), label, hexLabel, onchange }: Props = $props();

  let text = $state(value);
  let bad = $state(false);
  const hintId = `hex-hint-${Math.random().toString(36).slice(2, 8)}`;
  const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
  const full = (v: string) => (v.length === 4 ? `#${[...v.slice(1)].map((c) => c + c).join('')}` : v).toLowerCase();

  // The value can be changed from outside (a theme brought in, say): the text follows, unless it already says the same.
  $effect(() => {
    const v = value;
    untrack(() => {
      if (HEX.test(text.trim()) && full(text.trim()) === v) return;
      text = v;
      bad = false;
    });
  });

  // Typing applies a colour as soon as it is one; whether it is a colour is only said when the field is left (or Enter), not on every key.
  function typed(e: Event & { currentTarget: HTMLInputElement }) {
    text = e.currentTarget.value;
    if (!HEX.test(text.trim())) return;
    bad = false;
    value = full(text.trim());
    onchange();
  }
  function settled() {
    bad = !HEX.test(text.trim());
  }
  function picked(e: Event & { currentTarget: HTMLInputElement }) {
    value = e.currentTarget.value;
    text = value;
    bad = false;
    onchange();
  }
</script>

<span class="field">
  <input type="color" aria-label={label} {value} oninput={picked} />
  <input
    type="text"
    aria-label={hexLabel}
    value={text}
    oninput={typed}
    onchange={settled}
    onblur={settled}
    aria-invalid={bad}
    aria-describedby={bad ? hintId : undefined}
    spellcheck="false"
    autocomplete="off"
    maxlength="7"
  />
  {#if bad}<span class="hint" id={hintId}>{t('studio.badHex')}</span>{/if}
</span>

<style>
  .field {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }
  input[type='color'] {
    inline-size: 36px;
    block-size: 28px;
    padding: 1px;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    cursor: pointer;
  }
  input[type='text'] {
    inline-size: 9ch;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
  }
  input[aria-invalid='true'] {
    border-color: var(--signal-coral);
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .hint {
    flex-basis: 100%;
    color: var(--signal-coral-ink);
    font-size: var(--text-sm);
  }
</style>

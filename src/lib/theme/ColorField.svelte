<script lang="ts">
  // A colour chosen two ways that stay in step: the system colour input and the hex written out. Text that is not a
  // colour is flagged and the last good colour stays.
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
  const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
  const full = (v: string) => (v.length === 4 ? `#${[...v.slice(1)].map((c) => c + c).join('')}` : v).toLowerCase();

  function typed(e: Event & { currentTarget: HTMLInputElement }) {
    text = e.currentTarget.value;
    bad = !HEX.test(text.trim());
    if (bad) return;
    value = full(text.trim());
    onchange();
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
  <input type="text" aria-label={hexLabel} value={text} oninput={typed} aria-invalid={bad} spellcheck="false" autocomplete="off" maxlength="7" />
  {#if bad}<span class="hint" role="alert">{t('studio.badHex')}</span>{/if}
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

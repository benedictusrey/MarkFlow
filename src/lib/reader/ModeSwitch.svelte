<script lang="ts">
  // The Markdown | Preview switch: a two-segment radio group whose raised pill slides between the segments.
  import { effectiveKeys, formatKeys } from '../commands/keymap';
  import { getContext } from '../commands/registry';
  import { t } from '../i18n/t';
  import { setMode, ui, type Mode, type Source } from '../state/ui.svelte';

  interface Props {
    disabled?: boolean;
  }
  let { disabled = false }: Props = $props();

  const modes: Array<{ id: Mode; label: string }> = [
    { id: 'markdown', label: 'mode.markdown' },
    { id: 'preview', label: 'mode.preview' },
  ];
  let buttons: HTMLButtonElement[] = [];

  const index = $derived(modes.findIndex((m) => m.id === ui.mode));
  const shortcut = $derived(formatKeys(effectiveKeys('view.toggleMode'), getContext().platform));
  const name = (key: string) => (shortcut ? `${t(key)} (${shortcut})` : t(key));

  function choose(i: number, source: Source) {
    setMode(modes[i]!.id, source);
    buttons[i]?.focus();
  }

  function onkeydown(e: KeyboardEvent, i: number) {
    let next: number;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % modes.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i + modes.length - 1) % modes.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = modes.length - 1;
    else return;
    e.preventDefault();
    choose(next, 'keyboard-radio');
  }
</script>

<div class="switch" role="radiogroup" aria-label={t('mode.label')}>
  <span class="pill" class:instant={ui.instant} style:transform="translateX({index * 100}%)" aria-hidden="true"></span>
  {#each modes as m, i (m.id)}
    <button
      type="button"
      role="radio"
      class="seg"
      aria-checked={i === index}
      aria-label={name(m.label)}
      title={name(m.label)}
      tabindex={i === index ? 0 : -1}
      {disabled}
      bind:this={buttons[i]}
      onclick={() => choose(i, 'pointer')}
      onkeydown={(e) => onkeydown(e, i)}
    >
      {#if m.id === 'markdown'}
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6" /></svg>
      {:else}
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path d="M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
        </svg>
      {/if}
      <span class="label">{t(m.label)}</span>
    </button>
  {/each}
</div>

<style>
  .switch {
    --seg-w: 100px;
    position: relative;
    display: grid;
    grid-template-columns: repeat(2, var(--seg-w));
    block-size: 28px;
    padding: 2px;
    box-sizing: border-box;
    background: var(--bg-panel);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
  }
  .pill {
    position: absolute;
    inset-block: 2px;
    inset-inline-start: 2px;
    inline-size: var(--seg-w);
    background: var(--bg-elevated);
    border-radius: calc(var(--radius-control) - 1px);
    box-shadow: var(--shadow-raised);
    transition: transform var(--motion-base) var(--ease-enter);
    will-change: transform;
  }
  /* Switched from the keyboard: the control is already there when the eye looks for it. */
  .pill.instant {
    transition-duration: var(--motion-instant);
  }
  .seg {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: calc(var(--radius-control) - 1px);
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    cursor: default;
  }
  .seg svg {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .seg[aria-checked='true'] {
    color: var(--text-primary);
  }
  .seg:hover:not(:disabled):not([aria-checked='true']) {
    color: var(--text-primary);
  }
  .seg:active:not(:disabled) {
    opacity: 0.7;
  }
  .seg:focus-visible {
    outline-offset: -1px;
  }
  .seg:disabled {
    opacity: 0.4;
  }

  /* Narrow windows keep the icons; the tooltip and the accessible name carry the words. */
  @media (max-width: 899.98px) {
    .switch {
      --seg-w: 32px;
    }
    .label {
      display: none;
    }
  }
</style>

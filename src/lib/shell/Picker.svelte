<script lang="ts" module>
  export interface PickerItem {
    id: string;
    /** What the row says, with the characters at `positions` marked. */
    title: string;
    positions?: number[];
    /** Muted text after the title (a folder). */
    detail?: string;
    /** The shortcut shown at the end of the row. */
    keys?: string;
    disabled?: boolean;
  }
</script>

<script lang="ts">
  // A modal popover with a search field and a list: the command palette and quick open are both this. Arrow keys
  // move, Enter picks, Esc closes and the keys go back to where they were. Every key is handled here while it is up.
  import { onMount, tick } from 'svelte';
  import { t } from '../i18n/t';
  import { enterModal } from '../state/modal';

  interface Props {
    label: string;
    placeholder: string;
    query: string;
    items: PickerItem[];
    /** Said under the list (a cap, or why the chosen row cannot run). */
    note?: string;
    empty: string;
    onpick: (item: PickerItem) => void;
    onclose: () => void;
  }
  let { label, placeholder, query = $bindable(), items, note = '', empty, onpick, onclose }: Props = $props();

  /** Rows drawn at once; a long list is cut and the rest is reached by typing. */
  const SHOWN = 60;
  let active = $state(0);
  let box: HTMLDivElement | undefined = $state();
  let input: HTMLInputElement | undefined = $state();
  let open = $state(false);

  const shown = $derived(items.slice(0, SHOWN));
  // A new query starts at the best match.
  $effect(() => {
    void query;
    active = 0;
  });
  $effect(() => {
    void active;
    void tick().then(() => (box?.querySelector('[aria-selected="true"]') as HTMLElement | null)?.scrollIntoView?.({ block: 'nearest' }));
  });

  function move(delta: number): void {
    if (shown.length === 0) return;
    active = (active + delta + shown.length) % shown.length;
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.isComposing) return;
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        onclose();
        break;
      case 'ArrowDown':
        e.preventDefault();
        move(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        move(-1);
        break;
      case 'PageDown':
        e.preventDefault();
        move(8);
        break;
      case 'PageUp':
        e.preventDefault();
        move(-8);
        break;
      case 'Enter': {
        e.preventDefault();
        const it = shown[active];
        if (it) onpick(it);
        break;
      }
      case 'Tab':
        // The field is the only stop.
        e.preventDefault();
        break;
    }
  }

  onMount(() => {
    const before = document.activeElement as HTMLElement | null;
    const leave = enterModal();
    input?.focus();
    const frame = requestAnimationFrame(() => (open = true));
    return () => {
      cancelAnimationFrame(frame);
      leave();
      queueMicrotask(() => before?.focus());
    };
  });

  /** The title cut at the marked characters. */
  function pieces(title: string, positions: number[] = []): Array<{ text: string; hit: boolean }> {
    if (positions.length === 0) return [{ text: title, hit: false }];
    const set = new Set(positions);
    const out: Array<{ text: string; hit: boolean }> = [];
    for (let i = 0; i < title.length; i++) {
      const hit = set.has(i);
      const last = out[out.length - 1];
      if (last && last.hit === hit) last.text += title[i];
      else out.push({ text: title[i]!, hit });
    }
    return out;
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_interactive_supports_focus -->
<div class="catch" onpointerdown={(e) => e.target === e.currentTarget && onclose()}>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="box" class:open role="dialog" aria-modal="true" aria-label={label} bind:this={box} {onkeydown}>
    <input
      bind:this={input}
      type="text"
      role="combobox"
      aria-expanded="true"
      aria-controls="picker-list"
      aria-autocomplete="list"
      aria-activedescendant={shown[active] ? `picker-opt-${active}` : undefined}
      aria-label={label}
      {placeholder}
      bind:value={query}
      spellcheck="false"
      autocomplete="off"
    />
    <ul id="picker-list" role="listbox" aria-label={label}>
      {#each shown as it, i (it.id)}
        <li
          id="picker-opt-{i}"
          role="option"
          aria-selected={i === active}
          aria-disabled={it.disabled ? 'true' : undefined}
          class:active={i === active}
          class:disabled={it.disabled}
          onpointermove={() => (active = i)}
          onclick={() => onpick(it)}
          onkeydown={() => {}}
        >
          <span class="title">{#each pieces(it.title, it.positions) as p, k (k)}{#if p.hit}<mark>{p.text}</mark>{:else}{p.text}{/if}{/each}</span>
          {#if it.detail}<span class="detail">{it.detail}</span>{/if}
          {#if it.keys}<kbd>{it.keys}</kbd>{/if}
        </li>
      {:else}
        <li class="none" role="presentation">{empty}</li>
      {/each}
    </ul>
    <p class="note" role="status" aria-live="polite">{note || (items.length > SHOWN ? t('picker.more', { count: items.length - SHOWN }) : '')}</p>
  </div>
</div>

<style>
  .catch {
    position: fixed;
    inset: 0;
    z-index: 90;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding-block-start: 12vh;
  }
  .box {
    inline-size: min(560px, calc(100vw - var(--space-9)));
    max-block-size: 70vh;
    display: flex;
    flex-direction: column;
    background: var(--bg-elevated);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-menu);
    box-shadow: var(--shadow-popover);
    color: var(--text-primary);
    font-size: var(--text-base);
    transform-origin: center top;
    transform: scale(0.98);
    opacity: 0;
    transition:
      transform calc(var(--motion-base) * 0.75) var(--ease-exit),
      opacity calc(var(--motion-fade) * 0.75) var(--ease-exit);
  }
  .box.open {
    transform: none;
    opacity: 1;
    transition:
      transform var(--motion-base) var(--ease-enter),
      opacity var(--motion-fade) var(--ease-enter);
  }
  input {
    margin: var(--space-4);
    padding: var(--space-4) var(--space-5);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-md);
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  ul {
    margin: 0;
    padding: 0 var(--space-2);
    list-style: none;
    overflow: auto;
    min-block-size: 0;
  }
  li {
    display: flex;
    align-items: baseline;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-control);
    cursor: default;
  }
  li.active {
    background: color-mix(in srgb, var(--accent) 20%, transparent);
  }
  li.disabled {
    color: var(--text-muted);
    opacity: 0.6;
  }
  li.none {
    color: var(--text-muted);
  }
  .title {
    flex: none;
    max-inline-size: 70%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  mark {
    background: transparent;
    color: var(--accent);
    font-weight: 650;
  }
  .detail {
    flex: 1;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  kbd {
    margin-inline-start: auto;
    flex: none;
    color: var(--text-muted);
    font: inherit;
    font-size: var(--text-sm);
  }
  .note {
    margin: 0;
    padding: var(--space-3) var(--space-5);
    color: var(--text-muted);
    font-size: var(--text-sm);
    min-block-size: calc(var(--text-sm) * 1.5 + var(--space-5));
  }
</style>

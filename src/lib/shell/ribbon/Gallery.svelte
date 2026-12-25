<script lang="ts">
  // The Styles gallery: each entry is drawn in the look it gives. Resting the pointer or the focus on one shows it
  // on the caret line (a decoration only, nothing is written); a click applies it.
  import { onDestroy } from 'svelte';
  import { execute } from '../../commands/registry';
  import type { GalleryEntry } from './state.svelte';

  interface Props {
    entries: GalleryEntry[];
    label: string;
  }
  let { entries, label }: Props = $props();

  let previewing: GalleryEntry | null = null;
  function preview(entry: GalleryEntry, on: boolean) {
    if (on) {
      previewing = entry;
      entry.preview?.(true);
    } else if (previewing === entry) {
      previewing = null;
      entry.preview?.(false);
    }
  }

  function apply(entry: GalleryEntry) {
    preview(entry, false);
    void execute(entry.command, entry.arg);
  }

  onDestroy(() => {
    if (previewing) previewing.preview?.(false);
  });
</script>

<div class="gallery" role="group" aria-label={label}>
  {#each entries as e (e.id)}
    <button
      type="button"
      class="entry"
      data-roving
      data-cmd={e.command}
      onpointerenter={() => preview(e, true)}
      onpointerleave={() => preview(e, false)}
      onfocus={() => preview(e, true)}
      onblur={() => preview(e, false)}
      onclick={() => apply(e)}
    >
      <span class="sample {e.sample ?? ''}">{e.label}</span>
    </button>
  {/each}
</div>

<style>
  .gallery {
    display: flex;
    gap: var(--space-2);
    grid-row: 1 / span 3;
    align-self: center;
    align-items: center;
    padding: var(--space-1);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-menu);
    background: var(--bg-editor);
  }
  .entry {
    display: grid;
    place-items: center;
    block-size: 40px;
    min-inline-size: 64px;
    padding: 0 var(--space-4);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    cursor: default;
  }
  .entry:hover,
  .entry:focus-visible {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
  }
  .entry:active {
    background: color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .entry:focus-visible {
    outline-offset: -2px;
  }
  .sample {
    white-space: nowrap;
    line-height: 1.2;
    font-size: var(--text-sm);
  }
  .sample.h1,
  .sample.h2,
  .sample.h3,
  .sample.h4,
  .sample.h5,
  .sample.h6 {
    font-weight: var(--heading-weight);
  }
  .sample.h1 {
    font-size: 1.35em;
  }
  .sample.h2 {
    font-size: 1.2em;
  }
  .sample.h3 {
    font-size: 1.1em;
  }
</style>

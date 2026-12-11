<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '../../../i18n/t';
  import { backstage } from '../backstageState.svelte';
  import { registerBuiltinSections } from '../preferences/builtin';
  import { preferencesSections } from '../preferences/registry.svelte';

  // Registered while the page is up; a later task's sections are registered by that task and show up here as well.
  onMount(registerBuiltinSections);

  const sections = $derived(preferencesSections());
  const current = $derived(sections.find((s) => s.id === backstage.section) ?? sections[0]);
</script>

<div class="prefs">
  <ul class="sections" aria-label={t('prefs.sections')}>
    {#each sections as s (s.id)}
      <li>
        <button type="button" aria-current={s.id === current?.id ? 'true' : undefined} onclick={() => (backstage.section = s.id)}>{s.title}</button>
      </li>
    {/each}
  </ul>
  <div class="body">
    {#if current}
      <h3>{current.title}</h3>
      {#key current.id}
        <current.component />
      {/key}
    {/if}
  </div>
</div>

<style>
  .prefs {
    display: grid;
    grid-template-columns: 180px minmax(0, 1fr);
    gap: var(--space-8);
    max-inline-size: 900px;
  }
  .sections {
    display: grid;
    align-content: start;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .sections button {
    inline-size: 100%;
    padding: var(--space-3) var(--space-5);
    border: 0;
    border-inline-start: 2px solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .sections button:hover {
    background: var(--bg-panel);
  }
  .sections button[aria-current='true'] {
    border-inline-start-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
  }
  .sections button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .body {
    min-inline-size: 0;
  }
  h3 {
    margin: 0 0 var(--space-5);
    font-size: var(--text-md);
  }
</style>

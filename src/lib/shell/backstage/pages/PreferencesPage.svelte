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
    grid-template-columns: 176px minmax(0, 1fr);
    gap: var(--space-9);
    max-inline-size: 920px;
  }
  .sections {
    position: sticky;
    inset-block-start: 0;
    display: grid;
    align-content: start;
    align-self: start;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .sections button {
    inline-size: 100%;
    block-size: 32px;
    padding: 0 var(--space-5);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .sections button:hover {
    background: var(--bg-elevated);
    color: var(--text-primary);
  }
  .sections button:active {
    background: var(--bg-editor);
  }
  .sections button[aria-current='true'] {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    color: var(--text-primary);
    font-weight: 600;
  }
  .sections button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .body {
    min-inline-size: 0;
  }
  .body > h3 {
    margin: var(--space-3) 0 var(--space-5);
    font-size: var(--text-lg);
  }
  @media (max-width: 959.98px) {
    .prefs {
      grid-template-columns: 136px minmax(0, 1fr);
      gap: var(--space-6);
    }
  }
</style>

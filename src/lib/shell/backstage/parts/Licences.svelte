<script lang="ts" module>
  export interface Licence {
    id: string;
    name: string;
    text: string;
    packages: string[];
  }
  export interface LicenceFile {
    rust: boolean;
    licences: Licence[];
  }

  /**
   * The list `scripts/licences.mjs` writes before a build. A glob, not an import: a checkout that has not been
   * built yet has no file, and the page then says so instead of failing to compile. The list is a chunk of its
   * own, fetched only when the reader opens it.
   */
  const files = import.meta.glob<{ default: LicenceFile }>('../../../../generated/licences.json');

  export async function loadLicences(): Promise<LicenceFile | null> {
    const load = Object.values(files)[0];
    if (!load) return null;
    try {
      return (await load()).default;
    } catch {
      return null;
    }
  }
</script>

<script lang="ts">
  // About → Third-party licences: each licence text once, with the packages that use it. Collapsed by default.
  import { onMount } from 'svelte';
  import { t } from '../../../i18n/t';

  let file = $state<LicenceFile | null | undefined>(undefined);
  onMount(() => void loadLicences().then((f) => (file = f)));
  const packageCount = $derived(file ? file.licences.reduce((n, l) => n + l.packages.length, 0) : 0);
</script>

<section class="licences" aria-labelledby="licences-title">
  <h3 id="licences-title">{t('about.licences')}</h3>
  {#if file === undefined}
    <p class="muted" role="status">{t('about.licencesLoading')}</p>
  {:else if file === null}
    <p class="muted">{t('about.licencesMissing')}</p>
  {:else}
    <p class="muted">{t('about.licencesSummary', { packages: packageCount, texts: file.licences.length })}</p>
    {#if !file.rust}<p class="muted">{t('about.licencesNoRust')}</p>{/if}
    <ul>
      {#each file.licences as lic, i (i)}
        <li>
          <details>
            <summary><span class="id">{lic.id}</span> <span class="muted">{lic.packages.join(', ')}</span></summary>
            <pre>{lic.text}</pre>
          </details>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .licences {
    display: grid;
    gap: var(--space-4);
  }
  h3 {
    margin: 0;
    font-size: var(--text-base);
    font-weight: 600;
  }
  p {
    margin: 0;
  }
  .muted {
    color: var(--text-muted);
  }
  ul {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  summary {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    cursor: default;
  }
  summary:hover {
    background: var(--bg-panel);
  }
  summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .id {
    font-weight: 600;
  }
  pre {
    max-block-size: 320px;
    margin: var(--space-2) 0 var(--space-4);
    padding: var(--space-4);
    overflow: auto;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    font-family: var(--font-code);
    font-size: var(--text-sm);
    white-space: pre-wrap;
  }
</style>

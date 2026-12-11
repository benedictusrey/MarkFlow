<script lang="ts">
  // Folder search: literal by default, with regex and match-case switches. Results are grouped by file; a click
  // opens the file at the line.
  import { onMount, tick, untrack } from 'svelte';
  import { execute } from '../../commands/registry';
  import { activeEditor } from '../../editor/active';
  import { t } from '../../i18n/t';
  import type { SearchMatch } from '../../ipc/workspace';
  import { openAtLine } from '../../state/reveal';
  import { runSearch, search, searchSoon } from '../../state/search.svelte';
  import { sidebar } from '../../state/sidebar.svelte';
  import { workspace } from '../../state/workspace.svelte';

  let input: HTMLInputElement | undefined = $state();

  const key = (p: string) => p.replace(/\\/g, '/').toLowerCase();
  const relative = (p: string) => {
    const root = workspace.root ? key(workspace.root).replace(/\/+$/, '') + '/' : '';
    return root && key(p).startsWith(root) ? p.slice(root.length).replace(/\\/g, '/') : p;
  };
  const base = (p: string) => p.split(/[\\/]/).pop() ?? p;

  const groups = $derived.by(() => {
    const map = new Map<string, SearchMatch[]>();
    for (const m of search.matches) {
      const list = map.get(m.path);
      if (list) list.push(m);
      else map.set(m.path, [m]);
    }
    return [...map].map(([path, items]) => ({ path, items }));
  });

  const status = $derived(
    search.running
      ? t('search.running')
      : search.error
        ? ''
        : search.done
          ? search.matches.length === 0
            ? t('search.none')
            : search.truncated
              ? t('search.capped', { count: search.matches.length })
              : t(search.matches.length === 1 ? 'search.oneResult' : 'search.results', { count: search.matches.length, files: groups.length })
          : '',
  );

  function toggle(which: 'regex' | 'matchCase'): void {
    search[which] = !search[which];
    void runSearch();
  }

  function oninputkey(e: KeyboardEvent): void {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runSearch();
    } else if (e.key === 'ArrowDown') {
      const first = document.querySelector<HTMLElement>('.search .result');
      if (first) {
        e.preventDefault();
        first.focus();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      activeEditor()?.focus();
    }
  }

  function onresultkey(e: KeyboardEvent): void {
    const all = [...document.querySelectorAll<HTMLElement>('.search .result')];
    const i = all.indexOf(e.currentTarget as HTMLElement);
    if (e.key === 'ArrowDown') all[i + 1]?.focus();
    else if (e.key === 'ArrowUp') (all[i - 1] ?? input)?.focus();
    else return;
    e.preventDefault();
  }

  const focusInput = () => void tick().then(() => (input?.focus(), input?.select()));
  onMount(() => {
    // Opened by its command: the field takes the keys.
    if (sidebar.focusPanel === 'search' && sidebar.focusToken > 0) focusInput();
  });
  let seen = sidebar.focusToken;
  $effect(() => {
    const token = sidebar.focusToken;
    untrack(() => {
      if (token === seen) return;
      seen = token;
      if (sidebar.focusPanel === 'search') focusInput();
    });
  });

  function parts(m: SearchMatch): [string, string, string] {
    return [m.text.slice(0, m.start), m.text.slice(m.start, m.end), m.text.slice(m.end)];
  }
</script>

<div class="search">
  {#if !workspace.root}
    <div class="empty">
      <p>{t('search.noFolder')}</p>
      <button type="button" class="primary" onclick={() => void execute('file.openFolder')}>{t('file.openFolder')}</button>
    </div>
  {:else}
    <div class="box">
      <input
        bind:this={input}
        type="text"
        role="searchbox"
        aria-label={t('search.label')}
        placeholder={t('search.placeholder')}
        value={search.query}
        oninput={(e) => {
          search.query = e.currentTarget.value;
          searchSoon();
        }}
        onkeydown={oninputkey}
        spellcheck="false"
        autocomplete="off"
      />
      <button type="button" class="toggle" aria-pressed={search.matchCase} aria-label={t('search.matchCase')} title={t('search.matchCase')} onclick={() => toggle('matchCase')}>Aa</button>
      <button type="button" class="toggle mono" aria-pressed={search.regex} aria-label={t('search.regex')} title={t('search.regex')} onclick={() => toggle('regex')}>.*</button>
    </div>
    <p class="status" role="status" aria-live="polite">{status}</p>
    {#if search.error}<p class="error" role="alert">{search.error}</p>{/if}
    <div class="results">
      {#each groups as g (g.path)}
        <section aria-label={relative(g.path)}>
          <h3 title={g.path}><span class="file">{base(g.path)}</span><span class="dir">{relative(g.path) === base(g.path) ? '' : relative(g.path).slice(0, -base(g.path).length - 1)}</span><span class="count">{g.items.length}</span></h3>
          {#each g.items as m, i (m.line + ':' + m.start + ':' + i)}
            {@const [a, b, c] = parts(m)}
            <button type="button" class="result" onclick={() => void openAtLine(m.path, m.line)} onkeydown={onresultkey}>
              <span class="line">{m.line}</span><span class="text">{a}<mark>{b}</mark>{c}</span>
            </button>
          {/each}
        </section>
      {/each}
      {#if search.truncated}<p class="note">{t('search.cappedNote')}</p>{/if}
    </div>
  {/if}
</div>

<style>
  .search {
    display: flex;
    flex-direction: column;
    block-size: 100%;
    min-block-size: 0;
  }
  .box {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-4) var(--space-5) var(--space-2);
  }
  input {
    flex: 1;
    min-inline-size: 0;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .toggle {
    flex: none;
    inline-size: 28px;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: var(--text-sm);
    cursor: default;
    transition: background-color var(--motion-fast), color var(--motion-fast);
  }
  .toggle.mono {
    font-family: var(--font-code);
  }
  .toggle:hover {
    background: var(--bg-elevated);
  }
  .toggle[aria-pressed='true'] {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    color: var(--text-primary);
  }
  .toggle:focus-visible,
  .result:focus-visible,
  .primary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .status,
  .note {
    margin: 0;
    padding: var(--space-2) var(--space-5);
    color: var(--text-muted);
    font-size: var(--text-sm);
    min-block-size: calc(var(--text-sm) * 1.5);
  }
  .error {
    margin: 0;
    padding: var(--space-2) var(--space-5);
    color: var(--signal-coral);
  }
  .results {
    flex: 1;
    min-block-size: 0;
    overflow: auto;
  }
  h3 {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    margin: 0;
    padding: var(--space-3) var(--space-5) var(--space-1);
    font-size: var(--text-base);
    font-weight: 600;
  }
  .file {
    flex: none;
  }
  .dir {
    flex: 1;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
    font-weight: 400;
    font-size: var(--text-sm);
  }
  .count {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-weight: 400;
  }
  .result {
    display: flex;
    gap: var(--space-4);
    inline-size: 100%;
    padding: var(--space-1) var(--space-5);
    border: 0;
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .result:hover {
    background: var(--bg-elevated);
  }
  .line {
    flex: none;
    min-inline-size: 3ch;
    color: var(--text-muted);
    text-align: end;
  }
  .text {
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  mark {
    background: color-mix(in srgb, var(--accent) 28%, transparent);
    color: inherit;
    border-radius: 2px;
  }
  .empty {
    display: grid;
    gap: var(--space-4);
    justify-items: start;
    padding: var(--space-5);
    color: var(--text-muted);
  }
  .empty p {
    margin: 0;
  }
  .primary {
    padding: var(--space-2) var(--space-5);
    border: 1px solid var(--accent);
    border-radius: var(--radius-control);
    background: var(--accent);
    color: var(--bg-editor);
    font: inherit;
    cursor: default;
  }
</style>

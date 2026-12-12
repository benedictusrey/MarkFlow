<script lang="ts">
  // Every command with its shortcut. Change one by pressing the new chord; a chord another command uses is named
  // before it is taken. Changes are kept in the settings file.
  import { chordFromEvent, conflictsFor, displayKeys, findConflicts, formatKeys } from '../../../commands/keymap';
  import { all, get, getContext } from '../../../commands/registry';
  import { t } from '../../../i18n/t';
  import { settings, update } from '../../../state/settings.svelte';

  const platform = getContext().platform;
  let query = $state('');
  let capturing = $state<string | null>(null);
  let pending = $state<{ id: string; chord: string; others: string[] } | null>(null);
  let hint = $state('');

  const titleOf = (id: string) => get(id)?.title ?? id;
  const keysOf = (id: string) => formatKeys(displayKeys(id), platform);

  const rows = $derived.by(() => {
    void settings.keys.overrides;
    const q = query.trim().toLowerCase();
    const shared = new Map<string, string[]>();
    for (const c of findConflicts()) for (const id of c.ids) shared.set(id, c.ids.filter((x) => x !== id));
    return all()
      .map((c) => ({ id: c.id, title: c.title, keys: keysOf(c.id), changed: Object.hasOwn(settings.keys.overrides, c.id), shares: shared.get(c.id) ?? [] }))
      .filter((r) => !q || r.title.toLowerCase().includes(q) || r.keys.toLowerCase().includes(q))
      .sort((a, b) => a.title.localeCompare(b.title));
  });

  async function assign(id: string, chords: string[]) {
    const defaults = get(id)?.keys ?? [];
    const same = chords.length === defaults.length && chords.every((c, i) => c === defaults[i]);
    await update({ keys: { overrides: { [id]: same ? null : chords } } });
    capturing = null;
    pending = null;
    hint = '';
  }

  function onkey(e: KeyboardEvent, id: string) {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      capturing = null;
      pending = null;
      hint = '';
      return;
    }
    e.preventDefault();
    const chord = chordFromEvent(e, platform);
    if (!chord) {
      if (e.key.length === 1 || e.key.startsWith('Arrow') || ['Enter', 'Tab', 'Backspace', 'Delete'].includes(e.key)) hint = t('prefs.keyNeedsModifier');
      return;
    }
    hint = '';
    const others = conflictsFor(chord, id);
    if (others.length) pending = { id, chord, others };
    else void assign(id, [chord]);
  }

  const start = (node: HTMLElement) => node.focus();
</script>

<input type="search" class="search" aria-label={t('prefs.keySearch')} placeholder={t('prefs.keySearch')} bind:value={query} />
<ul class="rows" aria-label={t('prefs.keyboard')}>
  {#each rows as r (r.id)}
    <li>
      <div class="line">
        <span class="title">{r.title}</span>
        {#if capturing === r.id}
          <input
            class="capture"
            readonly
            use:start
            aria-label={t('prefs.keyPress', { name: r.title })}
            placeholder={t('prefs.keyPressShort')}
            onkeydown={(e) => onkey(e, r.id)}
            onblur={() => {
              if (!pending) capturing = null;
            }}
          />
        {:else}
          <kbd>{r.keys || t('prefs.keyNone')}</kbd>
          <button type="button" aria-label={t('prefs.keyChange', { name: r.title })} onclick={() => ((capturing = r.id), (pending = null), (hint = ''))}>{t('prefs.keyChangeShort')}</button>
          {#if r.keys}
            <button type="button" aria-label={t('prefs.keyRemove', { name: r.title })} onclick={() => void assign(r.id, [])}>{t('prefs.remove')}</button>
          {/if}
          {#if r.changed}
            <button type="button" aria-label={t('prefs.keyReset', { name: r.title })} onclick={() => void update({ keys: { overrides: { [r.id]: null } } })}>{t('prefs.keyResetShort')}</button>
          {/if}
        {/if}
      </div>
      {#if capturing === r.id && hint}<p class="note">{hint}</p>{/if}
      {#if pending?.id === r.id}
        <div class="conflict" role="alert">
          <p>{t('prefs.keyConflict', { keys: formatKeys([pending.chord], platform), others: pending.others.map(titleOf).join(', '), name: r.title })}</p>
          <button type="button" onclick={() => void assign(r.id, [pending!.chord])}>{t('prefs.keyUseAnyway')}</button>
          <button type="button" onclick={() => ((pending = null), (capturing = null))}>{t('dialog.cancel')}</button>
        </div>
      {:else if r.shares.length}
        <p class="note shared">{t('prefs.keyShared', { keys: r.keys, others: r.shares.map(titleOf).join(', ') })}</p>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .search {
    inline-size: 100%;
    box-sizing: border-box;
    margin-block-end: var(--space-4);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  .rows {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--border-subtle);
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .title {
    flex: 1;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  kbd {
    min-inline-size: 90px;
    color: var(--text-muted);
    font: inherit;
    font-size: var(--text-sm);
    text-align: end;
  }
  .capture {
    inline-size: 200px;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--accent);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  button {
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    font-size: var(--text-sm);
    cursor: default;
  }
  button:hover {
    border-color: var(--accent);
  }
  button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .note {
    margin: var(--space-2) 0 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .shared {
    color: var(--signal-amber-ink);
  }
  .conflict {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin-block-start: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border-inline-start: 3px solid var(--signal-amber);
    background: var(--bg-panel);
  }
  .conflict p {
    flex: 1 1 100%;
    margin: 0;
  }
</style>

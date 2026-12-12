<script lang="ts">
  // The theme gallery: one tile per theme, drawn in that theme's own colours, a radio group. Picking one shows it at
  // once (before the settings are saved) and saves it; Enter or Space picks, the arrow keys only move.
  import { notify } from '../../commands/builtin/util';
  import { t } from '../../i18n/t';
  import { settings, update } from '../../state/settings.svelte';
  import { BUILTIN_THEMES } from '../../theme/builtin';
  import { pickThemePatch } from '../../theme/select';
  import { showTheme, themeState } from '../../theme/sync.svelte';
  import { ensureUserThemes, userThemes } from '../../theme/userThemes.svelte';
  import Icon from '../Icon.svelte';

  interface Props {
    done: () => void;
  }
  let { done }: Props = $props();

  // The user's own themes are read the first time the gallery opens.
  void ensureUserThemes();

  // The tab stop: the tile that shows, else the first. It follows the focus.
  let stop = $state<string | null>(null);
  // The built-in themes, then the user's own, named as the user named them.
  const entries = $derived([...BUILTIN_THEMES.map(({ id, def }) => ({ id, def, label: t(`theme.${id}`) })), ...userThemes.list.map(({ id, def }) => ({ id, def, label: def.name }))]);
  const stopId = $derived(stop ?? (entries.some((x) => x.id === themeState.id) ? themeState.id : entries[0]!.id));

  function pick(id: string) {
    const started = performance.now();
    const chosen = pickThemePatch(id, settings.theme, themeState.systemDark);
    done();
    if (!chosen) return;
    const before = themeState.id;
    showTheme(id, started);
    if (chosen.stoppedFollowing) notify(t('theme.stoppedFollowing', { name: entries.find((x) => x.id === id)?.label ?? id }));
    void update(chosen.patch).catch(() => {
      notify(t('theme.saveFailed'), 'warning');
      // Only while this pick is still what shows: a later pick is never undone by an earlier failure.
      if (themeState.id === id) showTheme(before);
    });
  }

  function onkeydown(e: KeyboardEvent) {
    const tiles = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="radio"]')];
    const at = Math.max(0, tiles.indexOf(document.activeElement as HTMLElement));
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: tiles.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tiles[(to + tiles.length) % tiles.length]!;
    stop = next.dataset.theme ?? null;
    next.focus();
  }

  // Opens on the tile that shows.
  function start(node: HTMLElement) {
    queueMicrotask(() => node.querySelector<HTMLElement>('[tabindex="0"]')?.focus());
  }
</script>

<div class="gallery" role="radiogroup" tabindex="-1" aria-label={t('view.themes')} {onkeydown} use:start>
  {#each entries as { id, def, label } (id)}
    {@const active = themeState.id === id}
    <button type="button" role="radio" aria-checked={active} aria-label={label} tabindex={stopId === id ? 0 : -1} data-theme={id} class="tile" onclick={() => pick(id)}>
      <span class="swatch" style:--sw-bg={def.colors['--bg-editor']} style:--sw-chrome={def.colors['--bg-chrome']} style:--sw-text={def.colors['--text-primary']} style:--sw-muted={def.colors['--text-muted']} style:--sw-accent={def.colors['--accent']} style:--sw-line={def.colors['--border-subtle']} aria-hidden="true">
        <span class="bar"></span>
        <span class="aa">Aa</span>
        <span class="line"></span>
        <span class="line short"></span>
        <span class="dot"></span>
      </span>
      <span class="name">
        <span class="label">{label}</span>
        <span class="tick" aria-hidden="true">{#if active}<Icon name="check" size={14} />{/if}</span>
      </span>
    </button>
  {/each}
</div>

<style>
  .gallery {
    display: grid;
    grid-template-columns: repeat(2, 132px);
    gap: var(--space-3);
    padding: var(--space-2);
    max-block-size: 60vh;
    overflow-y: auto;
  }
  .label {
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tile {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .tile:hover {
    background: var(--bg-panel);
  }
  .tile:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .tile[aria-checked='true'] {
    border-color: var(--accent);
  }
  .swatch {
    position: relative;
    display: block;
    block-size: 56px;
    overflow: hidden;
    border: 1px solid var(--sw-line);
    border-radius: var(--radius-control);
    background: var(--sw-bg);
    color: var(--sw-text);
  }
  .bar {
    position: absolute;
    inset-block-start: 0;
    inset-inline: 0;
    block-size: 10px;
    background: var(--sw-chrome);
    border-block-end: 1px solid var(--sw-line);
  }
  .aa {
    position: absolute;
    inset-block-start: 16px;
    inset-inline-start: 8px;
    font-size: var(--text-md);
    font-weight: 650;
    line-height: 1;
  }
  .line {
    position: absolute;
    inset-block-start: 40px;
    inset-inline: 8px 28px;
    block-size: 3px;
    border-radius: 2px;
    background: var(--sw-muted);
  }
  .line.short {
    inset-block-start: 47px;
    inset-inline-end: 52px;
  }
  .dot {
    position: absolute;
    inset-block-start: 18px;
    inset-inline-end: 8px;
    inline-size: 12px;
    block-size: 12px;
    border-radius: 50%;
    background: var(--sw-accent);
  }
  .name {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--text-sm);
  }
  .tick {
    display: inline-grid;
    inline-size: 14px;
    color: var(--accent);
  }
</style>

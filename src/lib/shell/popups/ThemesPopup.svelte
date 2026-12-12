<script lang="ts">
  // The theme gallery: one tile per theme, drawn in that theme's own colours. Picking one applies it at once.
  import { t } from '../../i18n/t';
  import { settings, update } from '../../state/settings.svelte';
  import { BUILTIN_THEMES } from '../../theme/builtin';
  import { pickThemePatch } from '../../theme/select';
  import { themeState } from '../../theme/sync.svelte';
  import Icon from '../Icon.svelte';

  interface Props {
    done: () => void;
  }
  let { done }: Props = $props();

  function pick(id: string) {
    const patch = pickThemePatch(id, settings.theme);
    done();
    if (patch) void update(patch);
  }

  // Arrow keys move over the tiles (two columns); Home and End go to the ends.
  function onkeydown(e: KeyboardEvent) {
    const tiles = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    const at = tiles.indexOf(document.activeElement as HTMLElement);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 }[e.key];
    let to = -1;
    if (step !== undefined) to = Math.min(tiles.length - 1, Math.max(0, at < 0 ? 0 : at + step));
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = tiles.length - 1;
    if (to < 0) return;
    e.preventDefault();
    tiles[to]?.focus();
  }

  // The tile that shows is the one to start on.
  function start(node: HTMLElement) {
    queueMicrotask(() => (node.querySelector<HTMLElement>('[aria-checked="true"]') ?? node.querySelector<HTMLElement>('[role="menuitemradio"]'))?.focus());
  }
</script>

<div class="gallery" role="menu" tabindex="-1" aria-label={t('view.themes')} {onkeydown} use:start>
  {#each BUILTIN_THEMES as { id, def } (id)}
    {@const active = themeState.id === id}
    <button type="button" role="menuitemradio" aria-checked={active} aria-label={t(`theme.${id}`)} data-theme={id} class="tile" onclick={() => pick(id)}>
      <span class="swatch" style:--sw-bg={def.colors['--bg-editor']} style:--sw-chrome={def.colors['--bg-chrome']} style:--sw-text={def.colors['--text-primary']} style:--sw-muted={def.colors['--text-muted']} style:--sw-accent={def.colors['--accent']} style:--sw-line={def.colors['--border-subtle']} aria-hidden="true">
        <span class="bar"></span>
        <span class="aa">Aa</span>
        <span class="line"></span>
        <span class="line short"></span>
        <span class="dot"></span>
      </span>
      <span class="name">
        <span>{t(`theme.${id}`)}</span>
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

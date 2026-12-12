<script lang="ts">
  // The title bar (A5): the app mark, the Quick Access Toolbar, the document name, the command search box and
  // the window buttons, all drawn here because the window has no frame of its own.
  import { onMount } from 'svelte';
  import appIcon from '../../assets/app-icon.png';
  import { effectiveKeys, formatKeys } from '../commands/keymap';
  import { execute, get, getContext, subscribe, type Command } from '../commands/registry';
  import { t } from '../i18n/t';
  import {
    isWindowMaximized,
    minimizeWindow,
    onWindowResized,
    requestCloseWindow,
    showSnapLayouts,
    snapFlyoutEnabled,
    toggleMaximizeWindow,
    windows11Build,
  } from '../ipc/api';
  import { documents } from '../state/documents.svelte';
  import { settings } from '../state/settings.svelte';
  import { backstage } from './backstage/backstageState.svelte';
  import { noteSyntheticAlt } from './altGuard';
  import Icon from './Icon.svelte';

  /** Windows 11 shows its Snap Layouts flyout after the pointer has rested on the maximise button this long. */
  const SNAP_HOVER_MS = 620;
  /** After a flyout call no other one is made for this long: a second Win+Z would close the first. */
  const SNAP_COOLDOWN_MS = 1500;
  /** Search box shortcut shown until the command palette says what it is. */
  const DEFAULT_SEARCH_KEYS = ['Alt-q'];

  // Commands are registered and removed while the app runs: look at the registry again whenever it changes.
  let registryVersion = $state(0);
  $effect(() => subscribe(() => registryVersion++));

  interface Entry {
    cmd: Command;
    label: string;
    disabled: boolean;
  }
  const platform = () => getContext().platform;
  const named = (title: string, id: string) => {
    const keys = formatKeys(effectiveKeys(id), platform());
    return keys ? `${title} (${keys})` : title;
  };
  const qat = $derived.by<Entry[]>(() => {
    void registryVersion;
    void documents.active.id;
    const out: Entry[] = [];
    for (const id of settings.ui.qat) {
      const cmd = get(id);
      if (!cmd) continue;
      const ctx = getContext();
      if (cmd.when && !cmd.when(ctx)) continue;
      out.push({ cmd, label: named(cmd.title, id), disabled: cmd.enabled ? !cmd.enabled(ctx) : false });
    }
    return out;
  });

  const search = $derived.by(() => {
    void registryVersion;
    const cmd = get('palette.open');
    const keys = effectiveKeys('palette.open');
    return {
      disabled: !cmd || (cmd.enabled ? !cmd.enabled(getContext()) : false),
      keys: formatKeys(keys.length ? keys : DEFAULT_SEARCH_KEYS, platform()),
    };
  });

  const doc = $derived(documents.active);
  const edited = $derived(documents.isDirty(doc.id));

  // ---- Window buttons ---------------------------------------------------------------------------------

  let maximized = $state(false);
  let snapAvailable = false;
  /** Windows' own setting for the flyout; read again whenever the window gets the focus. */
  let flyoutOn = false;
  let snapTimer: ReturnType<typeof setTimeout> | undefined;
  let hovering = false;
  /** A Shift, Ctrl, Alt or Win key is down: the helper's Win+Z would merge with it. */
  let modifierDown = false;
  let lastSnap = -Infinity;

  const refresh = async () => (maximized = await isWindowMaximized());

  onMount(() => {
    void refresh();
    void windows11Build().then((build) => (snapAvailable = build > 0));
    const refreshFlyout = () => void snapFlyoutEnabled().then((on) => (flyoutOn = on));
    const keys = (e: KeyboardEvent) => (modifierDown = e.shiftKey || e.ctrlKey || e.altKey || e.metaKey);
    const lost = () => {
      modifierDown = false;
      clearTimeout(snapTimer);
    };
    refreshFlyout();
    window.addEventListener('focus', refreshFlyout);
    window.addEventListener('keydown', keys, true);
    window.addEventListener('keyup', keys, true);
    window.addEventListener('blur', lost);
    let stop = () => {};
    let gone = false;
    void onWindowResized(() => void refresh()).then((off) => (gone ? off() : (stop = off)));
    return () => {
      gone = true;
      window.removeEventListener('focus', refreshFlyout);
      window.removeEventListener('keydown', keys, true);
      window.removeEventListener('keyup', keys, true);
      window.removeEventListener('blur', lost);
      stop();
      clearTimeout(snapTimer);
    };
  });

  /** Everything that has to hold, now and again when the timer fires, for the flyout to be worth showing. */
  const snapReady = () =>
    snapAvailable &&
    flyoutOn &&
    settings.appearance.snapHover &&
    hovering &&
    !modifierDown &&
    document.hasFocus() &&
    Date.now() - lastSnap >= SNAP_COOLDOWN_MS;

  const snapSoon = (e: MouseEvent) => {
    hovering = true;
    modifierDown = modifierDown || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey;
    clearTimeout(snapTimer);
    if (!snapReady()) return;
    snapTimer = setTimeout(() => {
      if (!snapReady()) return;
      lastSnap = Date.now();
      // The helper taps Alt after the flyout opens; the app must not take that for the user's key.
      noteSyntheticAlt();
      void showSnapLayouts();
    }, SNAP_HOVER_MS);
  };
  const snapCancel = () => clearTimeout(snapTimer);
  const snapLeave = () => {
    hovering = false;
    snapCancel();
  };
</script>

<header class="titlebar" data-tauri-drag-region aria-label={t('titlebar.label')}>
  <img class="mark" src={appIcon} alt="" width="16" height="16" draggable="false" data-tauri-drag-region />

  <div class="qat" role="toolbar" aria-label={t('titlebar.qat')} inert={backstage.open}>
    {#each qat as e (e.cmd.id)}
      <button type="button" class="tool" disabled={e.disabled} aria-label={e.label} title={e.label} onclick={() => void execute(e.cmd.id)}>
        <Icon name={e.cmd.icon} />
      </button>
    {/each}
  </div>

  <div class="doc" data-tauri-drag-region>
    <span class="name" data-tauri-drag-region>{doc.name}</span>
    {#if edited}<span class="edited" data-tauri-drag-region>{t('titlebar.edited')}</span>{/if}
    <span class="app" data-tauri-drag-region>MarkFlow</span>
  </div>

  <button type="button" class="search" inert={backstage.open} disabled={search.disabled} aria-label={t('titlebar.searchLabel')} onclick={() => void execute('palette.open')}>
    <Icon name="search" size={14} />
    <span class="prompt">{t('titlebar.search')}</span>
    <kbd>{search.keys}</kbd>
  </button>

  <div class="controls">
    <button type="button" class="ctrl" aria-label={t('window.minimize')} onclick={() => void minimizeWindow()}>
      <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M0 5.5h10" /></svg>
    </button>
    <button
      type="button"
      class="ctrl"
      aria-label={maximized ? t('window.restore') : t('window.maximize')}
      onclick={() => {
        snapCancel();
        void toggleMaximizeWindow();
      }}
      onmouseenter={snapSoon}
      onmouseleave={snapLeave}
      onblur={snapCancel}
    >
      {#if maximized}
        <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2.5 2.5V.5h7v7h-2" /><rect x="0.5" y="2.5" width="7" height="7" /></svg>
      {:else}
        <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><rect x="0.5" y="0.5" width="9" height="9" /></svg>
      {/if}
    </button>
    <button type="button" class="ctrl close" aria-label={t('window.close')} onclick={() => void requestCloseWindow()}>
      <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M0.5 0.5l9 9M9.5 0.5l-9 9" /></svg>
    </button>
  </div>
</header>

<style>
  .titlebar {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    block-size: 36px;
    padding-inline-start: var(--space-5);
    background: var(--bg-chrome);
    color: var(--text-primary);
    user-select: none;
  }
  /* With Mica behind the window the bar lets it show through. */
  :global(html[data-mica='on']) .titlebar {
    background: var(--chrome-translucent);
  }
  .mark {
    flex: none;
    pointer-events: none;
  }

  .qat {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .tool {
    display: grid;
    place-items: center;
    inline-size: 28px;
    block-size: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    cursor: default;
  }
  .tool:hover:not(:disabled) {
    background: var(--bg-panel);
  }
  .tool:active:not(:disabled) {
    background: var(--bg-elevated);
  }
  .tool:disabled {
    color: var(--text-muted);
    opacity: 0.5;
  }

  .doc {
    flex: 1;
    min-inline-size: 0;
    display: flex;
    align-items: center;
    gap: var(--space-4);
    align-self: stretch;
    padding-inline: var(--space-5);
    white-space: nowrap;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .edited,
  .app {
    color: var(--text-muted);
  }

  .search {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    inline-size: clamp(160px, 28vw, 320px);
    block-size: 26px;
    padding-inline: var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-muted);
    font: inherit;
    text-align: start;
    cursor: text;
  }
  .search:hover:not(:disabled) {
    border-color: var(--text-muted);
  }
  .search:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .prompt {
    flex: 1;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  kbd {
    font: inherit;
    font-size: var(--text-sm);
    color: var(--text-muted);
  }

  .controls {
    display: flex;
    align-self: stretch;
    margin-inline-start: var(--space-4);
  }
  .ctrl {
    display: grid;
    place-items: center;
    inline-size: 46px;
    block-size: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text-primary);
    cursor: default;
  }
  .ctrl svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1;
  }
  .ctrl:hover {
    background: var(--bg-elevated);
  }
  .ctrl:active {
    background: var(--bg-panel);
  }
  .ctrl.close:hover {
    background: var(--close-hover-bg);
    color: var(--close-hover-text);
  }
  .ctrl.close:active {
    background: var(--close-press-bg);
    color: var(--close-hover-text);
  }
  .ctrl:focus-visible {
    outline-offset: -3px;
  }
</style>

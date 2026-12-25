<script lang="ts">
  // The File backstage: Word's full-window view. It slides over the document (transform and opacity only), holds the
  // pages in a column on the left and the page itself on the right, and is modal while it is up: the rest of the app
  // is inert, Tab stays inside, Esc or the back arrow leaves and the focus goes back where it was.
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import FileOutput from '@lucide/svelte/icons/file-output';
  import FilePlus from '@lucide/svelte/icons/file-plus-corner';
  import FileText from '@lucide/svelte/icons/file-text';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import History from '@lucide/svelte/icons/history';
  import Info from '@lucide/svelte/icons/info';
  import Printer from '@lucide/svelte/icons/printer';
  import Save from '@lucide/svelte/icons/save';
  import Settings from '@lucide/svelte/icons/settings';
  import X from '@lucide/svelte/icons/x';
  import { onMount, tick, untrack } from 'svelte';
  import { activeEditor } from '../../editor/active';
  import { t } from '../../i18n/t';
  import { documents } from '../../state/documents.svelte';
  import { enterModal, modalDepth } from '../../state/modal';
  import { backstage, closeBackstage, PAGE_IDS, takeReturnTarget, type PageId } from './backstageState.svelte';
  import AboutPage from './pages/AboutPage.svelte';
  import ClosePage from './pages/ClosePage.svelte';
  import ExportPage from './pages/ExportPage.svelte';
  import HistoryPage from './pages/HistoryPage.svelte';
  import NewPage from './pages/NewPage.svelte';
  import OpenPage from './pages/OpenPage.svelte';
  import PreferencesPage from './pages/PreferencesPage.svelte';
  import PrintPage from './pages/PrintPage.svelte';
  import PropertiesPage from './pages/PropertiesPage.svelte';
  import SavePage from './pages/SavePage.svelte';

  let root: HTMLDivElement;
  let nav: HTMLElement;
  /** Up and in place (the slide has run). */
  let shown = $state(false);
  let ready = false;
  /** Below the title bar, which stays where it is: draggable, with its window buttons. */
  let top = $state(0);
  let exitTimer: ReturnType<typeof setTimeout> | undefined;

  // Groups: the pages that make or keep a document, what is known about it, then the program.
  const groups: PageId[][] = [
    ['new', 'open', 'save', 'export', 'print'],
    ['properties', 'history'],
    ['preferences', 'about', 'close'],
  ];
  const icons: Record<PageId, typeof X> = {
    new: FilePlus,
    open: FolderOpen,
    save: Save,
    export: FileOutput,
    print: Printer,
    properties: FileText,
    history: History,
    preferences: Settings,
    about: Info,
    close: X,
  };
  const title = $derived(t(`backstage.page.${backstage.page}`));

  /** How long the slide takes, read from the motion token (0 under reduced motion, and where nothing is styled). */
  function slowMs(): number {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--motion-slow').trim();
    const n = parseFloat(raw);
    return Number.isFinite(n) ? (raw.endsWith('ms') ? n : n * 1000) : 0;
  }

  const currentButton = () => nav?.querySelector<HTMLElement>(`[data-page="${backstage.page}"]`) ?? null;

  /** Focus goes back to what had it, or to the editor when that is gone (or was the File button itself). */
  function giveFocusBack() {
    const before = takeReturnTarget();
    void tick().then(() => {
      if (backstage.open) return;
      if (before && before.isConnected && before !== document.body && !before.classList.contains('file') && !root?.contains(before)) before.focus();
      else activeEditor()?.focus();
    });
  }

  onMount(() => {
    top = document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 0;
    // One frame in the start position, then the slide.
    void root.offsetWidth;
    ready = true;
    shown = backstage.open;
    currentButton()?.focus();
    return () => clearTimeout(exitTimer);
  });

  $effect(() => {
    if (backstage.open) {
      const leave = enterModal();
      untrack(() => {
        // The sheets show the document as it is, with the last thing typed.
        documents.beforeRead?.();
        clearTimeout(exitTimer);
        if (ready) {
          shown = true;
          currentButton()?.focus();
        }
      });
      return leave;
    }
    if (!ready) return;
    untrack(() => {
      shown = false;
      giveFocusBack();
      // Exits at 75 % of the enter time; the view is taken away once it has gone.
      const ms = slowMs() * 0.75;
      if (ms <= 0) backstage.mounted = false;
      else exitTimer = setTimeout(() => (backstage.mounted = false), ms);
    });
  });

  // Esc leaves, unless something inside (a dialog, a shortcut being captured) took the key.
  $effect(() => {
    const onkey = (e: KeyboardEvent) => {
      // A dialog or popup over the backstage (another modal) takes the key first.
      if (backstage.open && e.key === 'Escape' && !e.defaultPrevented && modalDepth() <= 1) {
        e.preventDefault();
        closeBackstage();
      }
    };
    window.addEventListener('keydown', onkey);
    return () => window.removeEventListener('keydown', onkey);
  });

  /** Tab goes round inside the backstage. */
  function trap(e: KeyboardEvent) {
    if (e.key !== 'Tab') return;
    const items = [...root.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hasAttribute('disabled'));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    const at = document.activeElement;
    if (!root.contains(at)) {
      e.preventDefault();
      first.focus();
    } else if (e.shiftKey && at === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="backstage"
  class:shown
  role="dialog"
  aria-modal="true"
  tabindex="-1"
  aria-label={t('backstage.label')}
  inert={!backstage.open}
  style:inset-block-start="{top}px"
  bind:this={root}
  onkeydown={trap}
>
  <nav class="nav" aria-label={t('backstage.pages')} bind:this={nav}>
    <button type="button" class="back" aria-label={t('backstage.back')} title={t('backstage.back')} onclick={closeBackstage}>
      <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
    </button>
    {#each groups as group, g (g)}
      <ul class:last={g === groups.length - 1}>
        {#each group as id (id)}
          {@const Glyph = icons[id]}
          <li>
            <button type="button" data-page={id} aria-current={backstage.page === id ? 'page' : undefined} onclick={() => (backstage.page = id)}>
              <Glyph size={18} strokeWidth={1.5} aria-hidden="true" />
              {t(`backstage.page.${id}`)}
            </button>
          </li>
        {/each}
      </ul>
    {/each}
  </nav>
  <section class="content" aria-labelledby="backstage-title">
    <h2 id="backstage-title">{title}</h2>
    {#key backstage.page}
      <div class="shell">
      {#if backstage.page === 'new'}<NewPage />
      {:else if backstage.page === 'open'}<OpenPage />
      {:else if backstage.page === 'save'}<SavePage />
      {:else if backstage.page === 'export'}<ExportPage />
      {:else if backstage.page === 'print'}<PrintPage />
      {:else if backstage.page === 'properties'}<PropertiesPage />
      {:else if backstage.page === 'history'}<HistoryPage />
      {:else if backstage.page === 'preferences'}<PreferencesPage />
      {:else if backstage.page === 'about'}<AboutPage />
      {:else if backstage.page === 'close'}<ClosePage />
      {/if}
      </div>
    {/key}
  </section>
</div>

<style>
  .backstage {
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    z-index: 50;
    display: grid;
    grid-template-columns: 232px minmax(0, 1fr);
    background: var(--bg-chrome);
    color: var(--text-primary);
    /* Entering: from the left, over the document. Leaving: the same way back, at 75 % of the time. */
    transform: translateX(-32px);
    opacity: 0;
    transition:
      transform calc(var(--motion-slow) * 0.75) var(--ease-exit),
      opacity calc(var(--motion-fade) * 0.75) var(--ease-exit);
  }
  .backstage.shown {
    transform: none;
    opacity: 1;
    transition:
      transform var(--motion-slow) var(--ease-enter),
      opacity var(--motion-fade) var(--ease-enter);
  }
  .nav {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: var(--space-5);
    border-inline-end: 1px solid var(--border-subtle);
    background: var(--bg-panel);
    overflow-y: auto;
  }
  .nav button {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    block-size: 36px;
    padding: 0 var(--space-5);
    border: 0;
    border-radius: var(--radius-menu);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .nav .back {
    flex: none;
    inline-size: 42px;
    justify-content: center;
  }
  ul {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  ul + ul {
    padding-block-start: var(--space-5);
    border-block-start: 1px solid var(--border-subtle);
  }
  ul.last {
    margin-block-start: auto;
  }
  .nav li button {
    inline-size: 100%;
  }
  .nav li :global(svg) {
    flex: none;
    color: var(--text-muted);
  }
  .nav button:hover {
    background: var(--bg-elevated);
  }
  .nav button:active {
    background: var(--bg-editor);
  }
  .nav li button[aria-current='page'] {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    font-weight: 600;
  }
  .nav li button[aria-current='page'] :global(svg) {
    color: var(--accent);
  }
  .nav button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .content {
    container-type: inline-size;
    min-inline-size: 0;
    padding: var(--space-9) var(--space-11) var(--space-11);
    overflow-y: auto;
    scrollbar-gutter: stable;
  }
  h2 {
    margin: 0 0 var(--space-8);
    font-size: var(--text-xl);
    font-weight: 600;
    line-height: 1.25;
  }
  .shell {
    max-inline-size: 1040px;
    animation: page-in var(--motion-fade) var(--ease-enter);
  }
  @keyframes page-in {
    from {
      opacity: 0;
    }
  }

  /* ---- What the pages are built from ---- */

  /* `:where` keeps these weak, so a page can set its own spacing. */
  :where(.content) :global(h3) {
    margin: var(--space-9) 0 var(--space-4);
    font-size: var(--text-md);
    font-weight: 600;
  }
  /* One bordered block of rows with hairlines between them: actions, facts and settings alike. */
  :where(.content) :global(.bs-group) {
    margin: 0;
    padding: 0;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-dialog);
    background: var(--bg-panel);
    list-style: none;
    overflow: clip;
  }
  .content :global(.bs-group > * + *) {
    border-block-start: 1px solid var(--border-subtle);
  }
  :where(.content) :global(.bs-rows > *) {
    padding-inline: var(--space-6);
  }
  /* The actions of a page beside the document they act on. */
  :where(.content) :global(.bs-two) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 232px;
    gap: var(--space-11);
    align-items: start;
  }
  :where(.content) :global(.bs-note) {
    margin: 0;
    color: var(--text-muted);
  }
  @container (max-width: 719.98px) {
    .content :global(.bs-two) {
      grid-template-columns: minmax(0, 1fr);
    }
    .content :global(.bs-two > .doc) {
      display: none;
    }
  }
  /* A small window gives the pages the room, not the margins. */
  @media (max-width: 959.98px) {
    .content {
      padding: var(--space-8);
    }
  }
</style>

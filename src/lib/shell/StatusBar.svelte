<script lang="ts">
  // The status bar (A5): position, word count, encoding, line ending, flavour and save state. Every item that
  // does something is a button that runs a command.
  import { tick } from 'svelte';
  import { caret } from '../editor/caret.svelte';
  import { execute, get, getContext, subscribe } from '../commands/registry';
  import { t } from '../i18n/t';
  import { documents } from '../state/documents.svelte';
  import { spellLanguages, type SpellLanguages } from '../ipc/suggest';
  import { setSpellingLanguage } from '../suggest/actions';
  import { settings } from '../state/settings.svelte';
  import { review, startReview, suggestionsOff } from '../suggest/review.svelte';
  import { ui, type StatusMenu } from '../state/ui.svelte';
  import type { Eol } from '../ipc/api';
  import { encodingLabel, reopenChoices, sameChoice, saveChoices } from './encodings';
  import Popover from './Popover.svelte';
  import { readability } from '../review/insights';
  import { GOAL_MAX, goalOf, setGoal } from '../state/goal.svelte';
  import { docStats, readingTime, type DocStats } from './stats';

  /** A change in the text waits this long before it is counted. */
  const STATS_DELAY_MS = 150;
  /** Past this size counting takes long enough to be worth waiting for. */
  const BIG_DOC = 1_000_000;

  const number = new Intl.NumberFormat();
  const doc = $derived(documents.active);
  const status = $derived(documents.saveStatus(doc.id));

  // The commands this bar needs may come and go (the editor, the palette), so their state is looked at again
  // whenever the registry changes.
  let registryVersion = $state(0);
  $effect(() => subscribe(() => registryVersion++));
  const gotoEnabled = $derived.by(() => {
    void registryVersion;
    void ui.mode;
    void ui.split;
    const cmd = get('edit.gotoLine');
    return !!cmd && (cmd.enabled?.(getContext()) ?? true);
  });

  // ---- Word count: counted after a pause, never while a key is going down ------------------------------

  let stats = $state<DocStats>({ words: 0, characters: 0, minutes: 0 });
  let countedDoc = '';
  $effect(() => {
    const { id, text } = documents.active;
    const first = id !== countedDoc;
    countedDoc = id;
    if (first) {
      // A document that was just opened or switched to is counted after it has been drawn, so a large one
      // does not delay what the user is waiting for.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const frame = requestAnimationFrame(() => (timer = setTimeout(() => (stats = docStats(text)), 0)));
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(timer);
      };
    }
    const timer = setTimeout(() => (stats = docStats(text)), text.length > BIG_DOC ? 5 * STATS_DELAY_MS : STATS_DELAY_MS);
    return () => clearTimeout(timer);
  });

  const goal = $derived(goalOf(doc));
  // Worked out only while the panel is open.
  const ease = $derived(ui.statusMenu === 'stats' ? readability(doc.text) : null);
  const wordsLabel = $derived(goal ? t('status.goal', { count: number.format(stats.words), goal: number.format(goal) }) : stats.words === 1 ? t('status.word') : t('status.words', { count: number.format(stats.words) }));
  const reading = $derived.by(() => {
    const r = readingTime(stats.words);
    return r.kind === 'none' ? t('stats.readingNone') : r.kind === 'under' ? t('stats.readingUnder') : t('stats.readingMinutes', { n: r.minutes });
  });

  // ---- Suggestions: the count in the Review pane --------------------------------------------------------

  $effect(() => startReview());
  const suggestionText = $derived(
    suggestionsOff() ? t('suggest.status.off') : review.items.length === 0 ? t('suggest.status.none') : review.items.length === 1 ? t('suggest.status.one') : t('suggest.status.many', { count: number.format(review.items.length) }),
  );

  // ---- Encoding and line ending ------------------------------------------------------------------------

  const encName = $derived(encodingLabel(doc.encoding, doc.bom));
  const eolName = $derived(t(`eol.${doc.eol}`));
  const eolChoices: Array<{ eol: Eol; hint: string }> = [
    { eol: 'lf', hint: 'eol.lfHint' },
    { eol: 'crlf', hint: 'eol.crlfHint' },
  ];

  // ---- The spelling language: the languages the system can check, loaded when the menu opens -------------

  let langs = $state<SpellLanguages | null>(null);
  $effect(() => {
    if (ui.statusMenu !== 'language') return;
    void spellLanguages(settings.suggestions.spellingLanguage).then(
      (l) => (langs = l),
      () => (langs = { languages: [], current: '', available: false }),
    );
  });

  let encView = $state<'root' | 'reopen' | 'save'>('root');
  let buttons: Partial<Record<StatusMenu, HTMLButtonElement>> = $state({});

  $effect(() => {
    if (ui.statusMenu !== 'encoding') encView = 'root';
  });

  const closeMenu = (menu: StatusMenu) => {
    if (ui.statusMenu === menu) ui.statusMenu = null;
  };

  async function show(view: 'root' | 'reopen' | 'save', from: HTMLElement) {
    const menu = from.closest<HTMLElement>('[role="menu"]');
    encView = view;
    await tick();
    menu?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')?.focus();
  }

  function onEncodingKey(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft' && encView !== 'root') {
      e.preventDefault();
      e.stopPropagation();
      void show('root', e.target as HTMLElement);
    }
  }

  async function reopen(encoding: string, close: (restore?: boolean) => void) {
    close();
    await documents.reopenWithEncoding(doc.id, encoding);
  }
</script>

<footer class="status" aria-label={t('status.label')}>
  <button
    type="button"
    class="item"
    disabled={!gotoEnabled}
    aria-label={t('status.position', { line: caret.line, col: caret.col })}
    onclick={() => void execute('edit.gotoLine')}
  >
    {t('status.positionShort', { line: number.format(caret.line), col: number.format(caret.col) })}
  </button>

  <button
    type="button"
    class="item"
    aria-haspopup="dialog"
    aria-expanded={ui.statusMenu === 'stats'}
    aria-label={t('status.wordsLabel', { count: number.format(stats.words) })}
    bind:this={buttons.stats}
    onclick={() => void execute('status.stats')}
  >
    {wordsLabel}
  </button>

  <button
    type="button"
    class="item"
    aria-haspopup="menu"
    aria-expanded={ui.statusMenu === 'encoding'}
    aria-label={t('encoding.label', { name: encName })}
    bind:this={buttons.encoding}
    onclick={() => void execute('status.encoding')}
  >
    {encName}
  </button>

  <button
    type="button"
    class="item"
    aria-haspopup="menu"
    aria-expanded={ui.statusMenu === 'eol'}
    aria-label={t('eol.label', { name: eolName })}
    title={doc.mixedEol ? t('eol.mixed', { name: eolName }) : undefined}
    bind:this={buttons.eol}
    onclick={() => void execute('status.eol')}
  >
    {eolName}
  </button>

  <span class="plain" aria-label={t('status.flavourLabel')}>{t('status.flavour')}</span>

  <button type="button" class="item" aria-label={t('suggest.status.label', { summary: suggestionText })} bind:this={buttons.language} onclick={() => void execute('review.pane')}>
    {suggestionText}
  </button>

  <span class="grow"></span>

  {#if status === 'failed'}
    <button type="button" class="item failed" aria-label={t('status.failedLabel')} onclick={() => documents.showSaveFailure(doc.id)}>
      <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" /></svg>
      {t('status.failed')}
    </button>
  {:else}
    <span class="plain save" aria-live="polite" data-state={status}>{t(`status.${status}`)}</span>
  {/if}

  {#if ui.statusMenu === 'stats' && buttons.stats}
    <Popover anchor={buttons.stats} role="dialog" label={t('stats.title')} onclose={() => closeMenu('stats')}>
      {#snippet children()}
        <dl class="stats">
          <dt>{t('stats.words')}</dt>
          <dd>{number.format(stats.words)}</dd>
          <dt>{t('stats.characters')}</dt>
          <dd>{number.format(stats.characters)}</dd>
          <dt>{t('stats.reading')}</dt>
          <dd>{reading}</dd>
          {#if ease}
            <dt title={t('stats.easeHint')}>{t('stats.ease')}</dt>
            <dd>{t('stats.easeValue', { ease: Math.round(Math.min(100, Math.max(0, ease.ease))), level: t(ease.ease >= 60 ? 'stats.easy' : ease.ease >= 30 ? 'stats.medium' : 'stats.hard') })}</dd>
            <dt>{t('stats.grade')}</dt>
            <dd>{Math.max(0, Math.round(ease.grade))}</dd>
          {/if}
        </dl>
        <label class="goal">
          <span>{t('stats.goal')}</span>
          <input type="number" min="0" max={GOAL_MAX} step="100" placeholder={t('stats.goalNone')} value={goal || ''} onchange={(e) => void setGoal(doc, Number(e.currentTarget.value))} />
        </label>
        {#if goal}<progress max={goal} value={Math.min(goal, stats.words)} aria-label={t('stats.goal')}></progress>{/if}
      {/snippet}
    </Popover>
  {/if}

  {#if ui.statusMenu === 'language' && buttons.language}
    <Popover anchor={buttons.language} role="menu" label={t('review.language.menu')} onclose={() => closeMenu('language')}>
      {#snippet children(close)}
        {#if langs && !langs.available}
          <p class="note">{t('review.language.unavailable')}</p>
        {:else if langs}
          {@const chosen = settings.suggestions.spellingLanguage}
          {#each [{ tag: 'auto', name: t('review.language.auto') }, ...langs.languages] as l (l.tag)}
            <button
              type="button"
              role="menuitemradio"
              class="entry"
              aria-checked={chosen.toLowerCase() === l.tag.toLowerCase()}
              onclick={() => {
                void setSpellingLanguage(l.tag);
                close();
              }}
            >
              <span class="tick" aria-hidden="true">{#if chosen.toLowerCase() === l.tag.toLowerCase()}<svg viewBox="0 0 24 24" width="14" height="14"><path d="M20 6 9 17l-5-5" /></svg>{/if}</span>
              <span>{l.name}</span>
              {#if l.tag === 'auto'}<span class="hint">{langs.current}</span>{/if}
            </button>
          {/each}
        {/if}
      {/snippet}
    </Popover>
  {/if}

  {#if ui.statusMenu === 'eol' && buttons.eol}
    <Popover anchor={buttons.eol} role="menu" label={t('eol.menu')} onclose={() => closeMenu('eol')}>
      {#snippet children(close)}
        {#each eolChoices as c (c.eol)}
          <button
            type="button"
            role="menuitemradio"
            class="entry"
            aria-checked={doc.eol === c.eol}
            onclick={() => {
              documents.setEol(doc.id, c.eol);
              close();
            }}
          >
            <span class="tick" aria-hidden="true">{#if doc.eol === c.eol}<svg viewBox="0 0 24 24" width="14" height="14"><path d="M20 6 9 17l-5-5" /></svg>{/if}</span>
            <span>{t(`eol.${c.eol}`)}</span>
            <span class="hint">{t(c.hint)}</span>
          </button>
        {/each}
      {/snippet}
    </Popover>
  {/if}

  {#if ui.statusMenu === 'encoding' && buttons.encoding}
    <Popover anchor={buttons.encoding} role="menu" label={t('encoding.menu')} onclose={() => closeMenu('encoding')}>
      {#snippet children(close)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="view" onkeydown={onEncodingKey}>
          {#if encView === 'root'}
            <button type="button" role="menuitem" class="entry" disabled={doc.path === null} onclick={(e) => void show('reopen', e.currentTarget)}>
              <span class="tick" aria-hidden="true"></span><span>{t('encoding.reopen')}</span>
            </button>
            <button type="button" role="menuitem" class="entry" onclick={(e) => void show('save', e.currentTarget)}>
              <span class="tick" aria-hidden="true"></span><span>{t('encoding.saveWith')}</span>
            </button>
          {:else}
            <button type="button" role="menuitem" class="entry back" onclick={(e) => void show('root', e.currentTarget)}>
              <span class="tick" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14"><path d="m15 18-6-6 6-6" /></svg></span><span>{encView === 'reopen' ? t('encoding.reopenTitle') : t('encoding.saveTitle')}</span>
            </button>
            {#each encView === 'reopen' ? reopenChoices() : saveChoices() as c (c.label)}
              {@const current = sameChoice(c, doc.encoding, doc.bom)}
              <button
                type="button"
                role="menuitemradio"
                class="entry"
                aria-checked={current}
                onclick={() => {
                  if (encView === 'reopen') void reopen(c.encoding, close);
                  else {
                    documents.setEncoding(doc.id, c.encoding, c.bom);
                    close();
                  }
                }}
              >
                <span class="tick" aria-hidden="true">{#if current}<svg viewBox="0 0 24 24" width="14" height="14"><path d="M20 6 9 17l-5-5" /></svg>{/if}</span><span>{c.label}</span>
              </button>
            {/each}
          {/if}
        </div>
      {/snippet}
    </Popover>
  {/if}
</footer>

<style>
  .status {
    display: flex;
    align-items: stretch;
    block-size: var(--status-height);
    padding-inline: var(--space-2);
    background: var(--bg-chrome);
    border-block-start: 1px solid var(--border-subtle);
    color: var(--text-muted);
    font-size: var(--text-sm);
    user-select: none;
    /* Counting up must not push the items beside it about. */
    font-variant-numeric: tabular-nums;
  }
  .item:first-child {
    min-inline-size: 100px;
  }
  .item,
  .plain {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding-inline: var(--space-4);
    white-space: nowrap;
  }
  .item {
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: default;
  }
  .item:hover:not(:disabled) {
    background: var(--bg-panel);
    color: var(--text-primary);
  }
  .item:active:not(:disabled) {
    background: var(--bg-editor);
  }
  .item[aria-expanded='true'] {
    background: var(--bg-panel);
    color: var(--text-primary);
  }
  .item:disabled {
    opacity: 0.55;
  }
  .item:focus-visible {
    outline-offset: -2px;
  }
  .grow {
    flex: 1;
  }
  .failed {
    color: var(--signal-coral-ink);
  }
  .failed svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .stats {
    display: grid;
    grid-template-columns: auto auto;
    gap: var(--space-2) var(--space-7);
    margin: 0;
    padding: var(--space-3) var(--space-5);
  }
  .stats dt {
    color: var(--text-muted);
  }
  .stats dd {
    margin: 0;
    text-align: end;
    font-variant-numeric: tabular-nums;
  }

  .goal {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-7);
    padding: var(--space-3) var(--space-5);
    border-block-start: 1px solid var(--border-subtle);
    color: var(--text-muted);
  }
  .goal input {
    inline-size: 88px;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  progress {
    display: block;
    inline-size: calc(100% - 2 * var(--space-5));
    block-size: 4px;
    margin: 0 var(--space-5) var(--space-4);
    border: 0;
    border-radius: 2px;
    background: var(--border-subtle);
    overflow: hidden;
  }
  progress::-webkit-progress-bar {
    background: transparent;
  }
  progress::-webkit-progress-value {
    background: var(--accent);
  }

  .view {
    display: grid;
  }
  .entry {
    display: grid;
    grid-template-columns: 16px 1fr auto;
    align-items: center;
    gap: var(--space-3);
    inline-size: 100%;
    padding: var(--space-3) var(--space-5) var(--space-3) var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    white-space: nowrap;
    cursor: default;
  }
  .entry:hover:not(:disabled),
  .entry:focus-visible {
    background: var(--bg-panel);
  }
  .entry:focus-visible {
    outline-offset: -2px;
  }
  .entry:disabled {
    color: var(--text-muted);
    opacity: 0.6;
  }
  .tick {
    display: grid;
    place-items: center;
    color: var(--accent);
  }
  .tick svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .note {
    margin: 0;
    padding: var(--space-3) var(--space-4);
    color: var(--text-muted);
    font-size: var(--text-sm);
    white-space: nowrap;
  }
  .hint {
    color: var(--text-muted);
  }
  .back .tick {
    color: var(--text-muted);
  }
</style>

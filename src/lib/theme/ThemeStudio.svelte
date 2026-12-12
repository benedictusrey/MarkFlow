<script lang="ts">
  // The Theme Studio: make a theme from one accent colour (and, if wanted, a paper and an ink), see it beside the
  // editor, the ribbon and the preview before anything changes, and see every contrast pair with what was adjusted.
  // The preview is a container of static markup that wears the draft's variables; nothing reaches the page until
  // "Use theme". This file is a lazy chunk: it is fetched when the Studio is first opened.
  import { tick } from 'svelte';
  import { notify } from '../commands/builtin/util';
  import { t } from '../i18n/t';
  import { themesExport, themesImportPick } from '../ipc/api';
  import DialogShell from '../shell/DialogShell.svelte';
  import { settings, update } from '../state/settings.svelte';
  import { colorSchemeOf } from './apply';
  import { builtinTheme } from './builtin';
  import ColorField from './ColorField.svelte';
  import { contrastChecks } from './contrast';
  import { generateWithReport } from './factory';
  import { themeError, isExists } from './errors';
  import { defaultThemeFor, pickThemePatch } from './select';
  import type { ThemeDef } from './schema';
  import { showTheme, themeState } from './sync.svelte';
  import { importThemeText } from './importTheme';
  import { slugOf } from './file';
  import { deleteUserTheme, ensureUserThemes, saveUserTheme, userThemes } from './userThemes.svelte';

  interface Props {
    onclose: () => void;
  }
  let { onclose }: Props = $props();

  void ensureUserThemes();

  // The seed.
  let name = $state(t('studio.defaultName'));
  let kind = $state<'dark' | 'light'>('dark');
  let accent = $state(builtinTheme('dusk')!.colors['--accent']);
  let paperOn = $state(false);
  let paper = $state('');
  let inkOn = $state(false);
  let ink = $state('');
  /** A theme brought in from a file is shown as it is, until a control is touched. */
  let imported = $state<{ id: string; def: ThemeDef } | null>(null);
  let status = $state<{ tone: 'info' | 'error'; text: string } | null>(null);
  /** A question asking to be answered in place of the controls: delete a theme, or replace a different one that has the same id. */
  let confirming = $state<{ kind: 'delete' | 'replace'; id: string; name: string; then?: 'use' } | null>(null);

  const report = $derived(generateWithReport({ kind, accent, paper: paperOn ? paper : undefined, ink: inkOn ? ink : undefined, name }));
  /** The generator reports a pair it could not make pass: nothing is saved, exported or used then (it should never happen). */
  const blocked = $derived(!imported && report.failed.length > 0);
  const shown = $derived(imported?.def ?? report.theme);
  const adjusted = $derived(new Set(imported ? [] : report.adjusted));
  const checks = $derived(contrastChecks(shown));
  const passing = $derived(checks.filter((c) => c.ok).length);

  const vars = $derived.by(() => {
    let css = `color-scheme:${colorSchemeOf(shown)};`;
    for (const group of [shown.colors, shown.syntax, shown.preview]) for (const [k, v] of Object.entries(group)) css += `${k}:${v};`;
    return css;
  });

  const tokenLabel = (name: string) => t(`studio.token.${name}`);
  const touched = () => {
    imported = null;
  };
  const say = (text: string, tone: 'info' | 'error' = 'info') => (status = { tone, text });

  function setPaper(on: boolean) {
    if (on && !paper) paper = shown.colors['--bg-editor'];
    paperOn = on;
    touched();
  }
  function setInk(on: boolean) {
    if (on && !ink) ink = shown.colors['--text-primary'];
    inkOn = on;
    touched();
  }

  /** Save the shown theme. A different theme with the same id is not replaced before the user says so. */
  async function saveShown(replace = false, then?: 'use'): Promise<string | null> {
    if (blocked) return null;
    try {
      const id = await saveUserTheme(shown, replace);
      say(t('studio.saved', { name: shown.name }));
      return id;
    } catch (e) {
      if (isExists(e)) await ask('replace', `user:${slugOf(shown.name)}`, shown.name, then);
      else say(t('studio.saveFailed', { reason: themeError(e) }), 'error');
      return null;
    }
  }

  async function exportShown() {
    if (blocked) return;
    try {
      const file = await themesExport(shown);
      if (file) say(t('studio.exported', { name: shown.name }));
    } catch (e) {
      say(e === 'bad-extension' ? themeError(e) : t('studio.writeFailed'), 'error');
    }
  }

  async function importFile() {
    let text: string;
    try {
      const picked = await themesImportPick();
      if (!picked) return;
      text = picked.text;
    } catch (e) {
      say(e === 'too-large' || e === 'bad-extension' ? themeError(e) : t('studio.readFailed'), 'error');
      return;
    }
    try {
      const id = await importThemeText(text);
      const def = userThemes.list.find((x) => x.id === id)!.def;
      imported = { id, def };
      say(t('studio.imported', { name: def.name }));
    } catch (e) {
      say(t('studio.importFailed', { reason: themeError(e) }), 'error');
    }
  }

  /** Show a saved theme on the page and remember the choice, as the gallery does; then the Studio is done. */
  function pick(id: string) {
    const started = performance.now();
    const chosen = pickThemePatch(id, settings.theme, themeState.systemDark);
    onclose();
    if (!chosen) return;
    const before = themeState.id;
    showTheme(id, started);
    if (chosen.stoppedFollowing) notify(t('theme.stoppedFollowing', { name: userThemes.list.find((x) => x.id === id)?.def.name ?? id }));
    void update(chosen.patch).catch(() => {
      notify(t('theme.saveFailed'), 'warning');
      if (themeState.id === id) showTheme(before);
    });
  }

  async function use() {
    const id = imported?.id ?? (await saveShown(false, 'use'));
    if (id) pick(id);
  }

  let cancelButton = $state<HTMLButtonElement>();
  let nameInput = $state<HTMLInputElement>();
  let yours = $state<HTMLElement>();
  let askedFrom: Element | null = null;

  async function ask(kind: 'delete' | 'replace', id: string, themeName: string, then?: 'use') {
    askedFrom = document.activeElement;
    confirming = { kind, id, name: themeName, then };
    await tick();
    cancelButton?.focus();
  }
  /** Point the settings at the default of the deleted theme's kind (every place they name it) and show that theme. */
  async function settleOnDefault(id: string, gone: ThemeDef) {
    const to = defaultThemeFor(gone);
    const cur = settings.theme;
    const patch: Record<string, string> = {};
    if (cur.id === id) patch.id = to;
    if (cur.dark === id) patch.dark = defaultThemeFor({ ...gone, kind: 'dark' });
    if (cur.light === id) patch.light = defaultThemeFor({ ...gone, kind: 'light' });
    if (themeState.id === id) showTheme(to);
    try {
      await update({ theme: patch });
    } catch {
      notify(t('theme.saveFailed'), 'warning');
    }
  }
  async function leaveQuestion() {
    confirming = null;
    await tick();
    const back = askedFrom instanceof HTMLElement && askedFrom.isConnected ? askedFrom : (yours ?? nameInput);
    back?.focus();
  }
  async function reallyReplace() {
    const target = confirming;
    if (!target) return;
    const id = await saveShown(true);
    await leaveQuestion();
    if (id && target.then === 'use') pick(id);
  }
  async function reallyDelete() {
    const target = confirming;
    if (!target) return;
    // The theme on screen is going: what it was is noted first, to settle on the default of its kind once the file is gone.
    const gone = userThemes.list.find((x) => x.id === target.id)?.def;
    const shownNow = themeState.id === target.id || settings.theme.id === target.id || settings.theme.dark === target.id || settings.theme.light === target.id;
    let deleted = false;
    try {
      await deleteUserTheme(target.id);
      deleted = true;
    } catch {
      // A failed delete leaves the settings and the page as they were.
      say(t('studio.deleteFailed'), 'error');
    }
    if (deleted) {
      // Nothing after the delete may be reported as the delete failing: settleOnDefault tells of its own failure.
      try {
        if (gone && shownNow) await settleOnDefault(target.id, gone);
      } catch {
        notify(t('theme.saveFailed'), 'warning');
      }
      if (imported?.id === target.id) imported = null;
      say(t('studio.deleted', { name: target.name }));
    }
    await leaveQuestion();
  }
</script>

<DialogShell
  title={confirming ? (confirming.kind === 'delete' ? t('studio.deleteTitle', { name: confirming.name }) : t('studio.replaceTitle', { name: confirming.name })) : t('studio.title')}
  titleId="theme-studio-title"
  wide
  oncancel={() => (confirming ? void leaveQuestion() : onclose())}
  onconfirm={() => {}}
>
  <!-- Always in the page, so what is said (Saved, Imported, an error) is read whichever of the two views is showing. -->
  <div class="status" role="status" aria-live="polite" class:error={blocked || status?.tone === 'error'}>{blocked ? t('studio.unreadable') : (status?.text ?? '')}</div>
  {#if confirming}
    <div class="question">
      <div class="note">{confirming.kind === 'delete' ? t('studio.deleteBody') : t('studio.replaceBody', { name: confirming.name })}</div>
      <div class="actions">
        <button type="button" bind:this={cancelButton} onclick={() => void leaveQuestion()}>{t('dialog.cancel')}</button>
        {#if confirming.kind === 'delete'}
          <button type="button" class="danger" onclick={() => void reallyDelete()}>{t('studio.deleteConfirm')}</button>
        {:else}
          <button type="button" class="danger" onclick={() => void reallyReplace()}>{t('studio.replaceConfirm')}</button>
        {/if}
      </div>
    </div>
  {:else}
    <div class="scroll">
      <div class="controls">
        <label class="group">
          <span class="label">{t('studio.name')}</span>
          <input type="text" class="text" bind:this={nameInput} bind:value={name} oninput={touched} maxlength="60" autocomplete="off" />
        </label>
        <fieldset class="group">
          <legend class="label">{t('studio.kind')}</legend>
          <span class="choices">
            <label class="choice"><input type="radio" name="studio-kind" value="dark" checked={kind === 'dark'} onchange={() => ((kind = 'dark'), touched())} />{t('studio.dark')}</label>
            <label class="choice"><input type="radio" name="studio-kind" value="light" checked={kind === 'light'} onchange={() => ((kind = 'light'), touched())} />{t('studio.light')}</label>
          </span>
        </fieldset>
        <div class="group">
          <span class="label">{t('studio.accent')}</span>
          <ColorField bind:value={accent} label={t('studio.accent')} hexLabel={t('studio.accentHex')} onchange={touched} />
        </div>
        <div class="group">
          <label class="choice"><input type="checkbox" checked={paperOn} onchange={(e) => setPaper(e.currentTarget.checked)} />{t('studio.setPaper')}</label>
          {#if paperOn}<ColorField bind:value={paper} label={t('studio.paper')} hexLabel={t('studio.paperHex')} onchange={touched} />{/if}
        </div>
        <div class="group">
          <label class="choice"><input type="checkbox" checked={inkOn} onchange={(e) => setInk(e.currentTarget.checked)} />{t('studio.setInk')}</label>
          {#if inkOn}<ColorField bind:value={ink} label={t('studio.ink')} hexLabel={t('studio.inkHex')} onchange={touched} />{/if}
        </div>
      </div>

      <div class="preview" data-studio-preview role="img" aria-label={t('studio.preview')} style={vars}>
        <div class="ribbon" data-pane="ribbon">
          <div class="strip">
            <span class="tab on">{t('studio.sample.tab.home')}</span>
            <span class="tab">{t('studio.sample.tab.insert')}</span>
            <span class="tab">{t('studio.sample.tab.view')}</span>
          </div>
          <div class="row">
            <span class="btn">{t('studio.sample.button')}</span>
            <span class="btn">{t('studio.sample.button2')}</span>
            <span class="btn accent">{t('studio.pane.ribbon')}</span>
          </div>
        </div>
        <div class="editor" data-pane="editor">
          <div class="cm-line cm-md-h1"><span class="cm-md-mark">#&nbsp;</span>{t('studio.sample.heading')}</div>
          <div class="cm-line">
            {t('studio.sample.before')} <span class="cm-md-selected">{t('studio.sample.selected')}</span>
            <span class="cm-md-link">{t('studio.sample.link')}</span>
            {t('studio.sample.after')} <span class="cm-md-code">{t('studio.sample.code')}</span>
          </div>
          <div class="cm-line cm-md-quote"><span class="cm-md-mark">&gt;&nbsp;</span>{t('studio.sample.quote')}</div>
          <div class="cm-line cm-md-codeblock">
            <span class="tok-keyword">{t('studio.sample.kw')}</span> <span class="tok-function">{t('studio.sample.fn')}</span> = <span class="tok-string">{t('studio.sample.str')}</span> <span class="tok-number">{t('studio.sample.num')}</span>
            <span class="tok-comment">{t('studio.sample.cm')}</span>
          </div>
        </div>
        <div class="mf-preview" data-pane="preview">
          <article class="mf-prose">
            <h1>{t('studio.sample.heading')}</h1>
            <!-- A link as the reading surface draws it; without an address it is neither focusable nor a link to a screen reader. -->
            <!-- svelte-ignore a11y_missing_attribute -->
            <p>{t('studio.sample.before')} <a>{t('studio.sample.link')}</a> {t('studio.sample.after')} <code>{t('studio.sample.code')}</code></p>
            <blockquote><p>{t('studio.sample.quote')}</p></blockquote>
            <pre><code><span class="tok-keyword">{t('studio.sample.kw')}</span> <span class="tok-function">{t('studio.sample.fn')}</span> = <span class="tok-string">{t('studio.sample.str')}</span> <span class="tok-number">{t('studio.sample.num')}</span> <span class="tok-comment">{t('studio.sample.cm')}</span></code></pre>
          </article>
        </div>
      </div>

      <section class="yours" bind:this={yours} tabindex="-1" aria-labelledby="studio-yours">
        <h3 id="studio-yours">{t('studio.yours')}</h3>
        {#if userThemes.list.length === 0}
          <div class="note">{t('studio.noneYet')}</div>
        {:else}
          <ul>
            {#each userThemes.list as saved (saved.id)}
              <li>
                <span class="swatches" aria-hidden="true">
                  <i style:background={saved.def.colors['--bg-editor']}></i><i style:background={saved.def.colors['--accent']}></i><i style:background={saved.def.colors['--text-primary']}></i>
                </span>
                <span class="saved-name">{saved.def.name}</span>
                <button type="button" aria-label={t('studio.useOneAria', { name: saved.def.name })} onclick={() => pick(saved.id)}>{t('studio.useOne')}</button>
                <button type="button" aria-label={t('studio.deleteAria', { name: saved.def.name })} onclick={() => void ask('delete', saved.id, saved.def.name)}>{t('studio.delete')}</button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>

      <section class="contrast" aria-labelledby="studio-contrast">
        <h3 id="studio-contrast">{t('studio.contrast')}</h3>
        <div class="note">{t('studio.contrastNote')}</div>
        <div class="summary">{t('studio.contrastSummary', { pass: passing, total: checks.length, adjusted: adjusted.size })}</div>
        <table data-studio-pairs>
          <thead>
            <tr><th scope="col">{t('studio.col.pair')}</th><th scope="col" class="num">{t('studio.col.ratio')}</th><th scope="col" class="num">{t('studio.col.needs')}</th><th scope="col">{t('studio.col.result')}</th></tr>
          </thead>
          <tbody>
            {#each checks as c (`${c.fg}|${c.bg}`)}
              <tr>
                <th scope="row">{t('studio.pairOn', { fg: tokenLabel(c.fg), bg: tokenLabel(c.bg) })}</th>
                <td class="num">{c.ratio.toFixed(2)}</td>
                <td class="num">{c.min}</td>
                <td class:fixed={(adjusted.has(c.fg) || adjusted.has(c.bg)) && c.ok} class:fail={!c.ok}>{!c.ok ? t('studio.below') : adjusted.has(c.fg) || adjusted.has(c.bg) ? t('studio.adjusted') : t('studio.pass')}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>
    </div>

    <div class="actions">
      <button type="button" class="primary" disabled={blocked} onclick={() => void use()}>{t('studio.use')}</button>
      <button type="button" disabled={blocked} onclick={() => void saveShown()}>{t('studio.save')}</button>
      <button type="button" disabled={blocked} onclick={() => void exportShown()}>{t('studio.export')}</button>
      <button type="button" onclick={() => void importFile()}>{t('studio.import')}</button>
      <span class="spacer"></span>
      <button type="button" onclick={onclose}>{t('studio.close')}</button>
    </div>
  {/if}
</DialogShell>

<style>
  .scroll {
    max-block-size: calc(100vh - 170px);
    overflow-y: auto;
    padding-inline-end: var(--space-3);
    margin-block-end: var(--space-5);
  }
  .controls {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    gap: var(--space-5) var(--space-6);
    margin-block-end: var(--space-5);
  }
  .group {
    display: grid;
    gap: var(--space-2);
    align-content: start;
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .label {
    padding: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .text {
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  .choices {
    display: flex;
    gap: var(--space-6);
  }
  .choice {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
  }
  input[type='radio'],
  input[type='checkbox'] {
    accent-color: var(--accent);
    margin: 0;
  }
  input:focus-visible,
  button:focus-visible,
  .yours:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  /* The preview: a scoped container wearing the draft's variables. Everything inside reads them, nothing outside does. */
  .preview {
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: auto 170px;
    overflow: hidden;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-menu);
    background: var(--bg-editor);
    color: var(--text-primary);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    pointer-events: none;
    user-select: none;
  }
  .ribbon {
    grid-column: 1 / -1;
    background: var(--bg-chrome);
    border-block-end: 1px solid var(--border-subtle);
  }
  .strip {
    display: flex;
    gap: var(--space-5);
    padding: var(--space-3) var(--space-5) 0;
    color: var(--text-muted);
  }
  .tab {
    padding-block-end: var(--space-2);
    border-block-end: 2px solid transparent;
  }
  .tab.on {
    color: var(--text-primary);
    border-block-end-color: var(--accent);
  }
  .row {
    display: flex;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-5);
    background: var(--bg-panel);
  }
  .btn {
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
  }
  .btn.accent {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--text-on-accent);
  }
  .editor {
    min-inline-size: 0;
    overflow: hidden;
    padding: var(--space-4) var(--space-5);
    font-family: var(--font-writing);
    font-size: var(--text-base);
    line-height: 1.55;
    border-inline-end: 1px solid var(--border-subtle);
  }
  .cm-md-h1 {
    color: var(--md-heading);
    font-size: var(--text-lg);
    font-weight: var(--heading-weight);
  }
  .cm-md-mark {
    color: var(--md-mark);
    font-family: var(--font-code);
  }
  .cm-md-link {
    color: var(--md-link);
    text-decoration: underline;
  }
  .cm-md-code {
    padding-inline: var(--space-2);
    background: var(--md-code-bg);
    font-family: var(--font-code);
  }
  .cm-md-selected {
    background: var(--selection);
  }
  .cm-md-quote {
    padding-inline-start: var(--space-4);
    border-inline-start: 3px solid var(--md-quote-bar);
    color: var(--text-muted);
  }
  .cm-md-codeblock {
    margin-block-start: var(--space-2);
    padding: var(--space-2) var(--space-4);
    background: var(--md-code-bg);
    font-family: var(--font-code);
    font-size: var(--text-sm);
  }
  .tok-keyword {
    color: var(--syntax-keyword);
  }
  .tok-function {
    color: var(--syntax-function);
  }
  .tok-string {
    color: var(--syntax-string);
  }
  .tok-number {
    color: var(--syntax-number);
  }
  .tok-comment {
    color: var(--syntax-comment);
  }
  /* The real reading surface, made small to fit its pane. */
  .preview :global(.mf-preview) {
    min-inline-size: 0;
    overflow: hidden;
  }
  .preview :global(.mf-prose) {
    --preview-size: 13px;
    inline-size: auto;
    margin: 0;
    padding: var(--space-4) var(--space-5);
  }
  .preview :global(.mf-prose > * + *) {
    margin-block-start: var(--space-3);
  }
  .preview :global(.mf-prose h1) {
    font-size: var(--text-lg);
  }
  .preview :global(.mf-prose pre) {
    padding: var(--space-3) var(--space-4);
  }
  .preview :global(.mf-prose blockquote) {
    padding-inline-start: var(--space-4);
  }
  .preview :global(.mf-prose blockquote p) {
    margin: 0;
  }

  .status {
    min-block-size: 1.4em;
    margin-block: 0 var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .status.error {
    color: var(--signal-coral-ink);
  }
  h3 {
    margin: var(--space-5) 0 var(--space-3);
    font-size: var(--text-base);
    font-weight: 600;
  }
  .note {
    margin-block-end: var(--space-4);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .yours ul {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .yours li {
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }
  .saved-name {
    flex: 1;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .swatches {
    display: inline-flex;
  }
  .swatches i {
    inline-size: 14px;
    block-size: 14px;
    border: 1px solid var(--border-control);
  }
  .summary {
    margin-block-end: var(--space-3);
    font-size: var(--text-sm);
  }
  table {
    inline-size: 100%;
    border-collapse: collapse;
    font-size: var(--text-sm);
  }
  th,
  td {
    padding: var(--space-2) var(--space-3);
    border-block-end: 1px solid var(--border-subtle);
    text-align: start;
    font-weight: 400;
  }
  thead th {
    color: var(--text-muted);
  }
  .num {
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
  .fixed {
    color: var(--signal-amber-ink);
  }
  .fail {
    color: var(--signal-coral-ink);
    font-weight: 600;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
  }
  .spacer {
    flex: 1;
  }
  .actions button,
  .yours button {
    padding: var(--space-3) var(--space-6);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-primary);
    font: inherit;
    cursor: pointer;
    transition: opacity var(--motion-fast);
  }
  .yours button {
    padding: var(--space-2) var(--space-4);
  }
  .actions button:hover,
  .yours button:hover {
    opacity: 0.85;
  }
  .actions button:active,
  .yours button:active {
    opacity: 0.7;
  }
  .actions button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--text-on-accent);
  }
  .actions button.danger {
    background: var(--close-hover-bg);
    border-color: var(--close-hover-bg);
    color: var(--close-hover-text);
  }
  .question {
    display: grid;
    gap: var(--space-5);
  }
  @media (forced-colors: active) {
    .preview {
      forced-color-adjust: none;
      border-color: ButtonText;
    }
  }
</style>

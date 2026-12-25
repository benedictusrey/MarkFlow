<script lang="ts">
  import { onMount } from 'svelte';
  import { bindKeys } from './lib/commands/keymap';
  import { registerAllBuiltins } from './lib/commands/builtin';
  import { execute, get, getContext } from './lib/commands/registry';
  import { picker } from './lib/state/picker.svelte';
  import { loadSidebar } from './lib/shell/sidebar/panels.svelte';
  import SidebarHost from './lib/shell/sidebar/SidebarHost.svelte';
  import { activeEditor } from './lib/editor/active';
  import { headingsOf } from './lib/editor/headings';
  import { refreshToc, tocChange } from './lib/editor/toc';
  import { t } from './lib/i18n/t';
  import { setWindowMica, setWindowTitle, windowReady } from './lib/ipc/api';
  import { painted } from './lib/state/painted';
  import InputBar from './lib/shell/InputBar.svelte';
  import PopupHost from './lib/shell/PopupHost.svelte';
  import QuickFixHost from './lib/shell/QuickFixHost.svelte';
  import { startAssist } from './lib/ai/assist.svelte';
  import { ignores } from './lib/suggest/engine.svelte';
  import { registerBuiltinSources } from './lib/suggest/hygiene';
  import { registerRibbonGalleries } from './lib/shell/ribbon/galleries';
  import CompareDialog from './lib/shell/CompareDialog.svelte';
  import { blockBrowserMenu } from './lib/shell/contextMenu';
  import ConfirmCloseDialog from './lib/shell/ConfirmCloseDialog.svelte';
  import DocTabs from './lib/shell/DocTabs.svelte';
  import GotoBar from './lib/shell/GotoBar.svelte';
  import InlineBar from './lib/shell/InlineBar.svelte';
  import QuitDialog from './lib/shell/QuitDialog.svelte';
  import Ribbon from './lib/shell/ribbon/Ribbon.svelte';
  import StatusBar from './lib/shell/StatusBar.svelte';
  import TitleBar from './lib/shell/TitleBar.svelte';
  import Workspace from './lib/shell/Workspace.svelte';
  import { backstage } from './lib/shell/backstage/backstageState.svelte';
  import { documents } from './lib/state/documents.svelte';
  import { goalFollows } from './lib/state/goal.svelte';
  import { startLifecycle } from './lib/state/lifecycle';
  import { loadSettings, settings } from './lib/state/settings.svelte';
  import { initSettingsFile, reloadAfterSave, validateSettingsWrite } from './lib/state/settingsFile';
  import { setMode, setSplitPct, ui } from './lib/state/ui.svelte';
  import { checkForUpdates, loadUpdateStatus } from './lib/state/updates.svelte';
  import { startThemeSync } from './lib/theme/sync.svelte';

  onMount(() => {
    const offs = [registerAllBuiltins(), registerBuiltinSources(), registerRibbonGalleries(), bindKeys(window), blockBrowserMenu(window), startAssist(), startThemeSync()];
    documents.beforeSave = refreshGenerated;
    documents.afterSave = (doc) => void reloadAfterSave(doc);
    documents.afterSaveAs = (doc) => {
      void ignores.moveTo(doc.id, doc.path);
      goalFollows(doc);
    };
    documents.validateWrite = validateSettingsWrite;
    documents.afterOpen = () => {
      if (settings.general.openIn === 'preview') setMode('preview');
    };
    void initSettingsFile();
    // The themes the user made: the theme in force waits for this list before it can say a user theme is gone.
    // The saved settings replace the defaults the first frame was drawn with.
    const settled = loadSettings()
      .catch(() => {})
      .finally(() => {
        settingsReady = true;
        setSplitPct(settings.ui.splitPct);
        // R136: an update check at start only in a build that has an updater, and only when the user turned it on.
        void loadUpdateStatus().then(() => {
          if (settings.updates.checkOnStart) void checkForUpdates(false);
        });
      });
    let stop: (() => void) | undefined;
    let unmounted = false;
    const opened = startLifecycle().then((s) => (unmounted ? s() : (stop = s)));
    // The window comes up once, with the user's settings and the file they asked for already on it.
    // The first files can be there before the settings are.
    void Promise.all([settled, opened]).then(() => {
      if (documents.active.path !== null) documents.afterOpen?.();
    });
    void Promise.allSettled([settled.then(() => (settings.ui.sidebar.open ? loadSidebar(settings.ui.sidebar.panel) : undefined)), opened])
      .then(painted)
      .then(windowReady)
      .then(() => setTimeout(fetchRest, 1500));
    return () => {
      unmounted = true;
      stop?.();
      documents.beforeSave = null;
      documents.afterSave = null;
      documents.afterOpen = null;
      documents.afterSaveAs = null;
      documents.validateWrite = null;
      offs.forEach((off) => off());
    };
  });

  /** The parts behind the first click are fetched once the start is over, so they come up without a pause. */
  function fetchRest(): void {
    void loadSidebar(settings.ui.sidebar.panel);
    void import('./lib/shell/backstage/Backstage.svelte');
    void import('./lib/shell/CommandPalette.svelte');
  }

  // The table of contents is kept current on save: one transaction in the editor for the document on screen,
  // a plain text rewrite for any other document (Save all).
  async function refreshGenerated(id: string): Promise<void> {
    if (id === documents.active.id) {
      const ed = activeEditor();
      if (ed) await refreshToc(ed.view, headingsOf);
      return;
    }
    const doc = documents.list.find((d) => d.id === id);
    if (!doc || !/toc/i.test(doc.text)) return;
    const text = doc.text;
    const change = tocChange(text, await headingsOf(text));
    if (change && documents.list.find((d) => d.id === id)?.text === text) documents.setText(id, text.slice(0, change.from) + change.insert + text.slice(change.to));
  }

  $effect(() => {
    const title = t('app.windowTitle', { name: documents.active.name });
    document.title = title;
    void setWindowTitle(title);
  });

  // Before the ribbon measures its groups at the new size.
  $effect.pre(() => {
    document.documentElement.dataset.density = settings.appearance.density;
  });
  // Ctrl and the wheel zoom the text. The listener that may cancel scrolling is there only while Ctrl is held.
  $effect(() => {
    let turned = 0;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      turned += e.deltaY;
      if (Math.abs(turned) < 60) return;
      void execute(turned < 0 ? 'view.zoomIn' : 'view.zoomOut');
      turned = 0;
    };
    const off = () => window.removeEventListener('wheel', wheel);
    const key = (e: KeyboardEvent) => (e.ctrlKey ? window.addEventListener('wheel', wheel, { passive: false }) : off());
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', off);
    return () => {
      off();
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', off);
    };
  });

  // Mica behind the title bar on Windows 11, when the setting allows it. The page stays solid everywhere else.
  let settingsReady = $state(false);
  $effect(() => {
    // Not before the saved setting is known: asking with the default first would flash Mica for someone who turned it off.
    if (!settingsReady) return;
    const wanted = settings.appearance.mica;
    void setWindowMica(wanted).then((on) => {
      ui.mica = on;
      document.documentElement.dataset.mica = on ? 'on' : 'off';
    });
  });

  const barActions = $derived.by(() => {
    const bar = documents.bar;
    if (!bar) return [];
    const dismiss = { label: t('bar.dismiss'), run: () => documents.dismissBar() };
    if (bar.action) {
      const command = bar.action.command;
      const cmd = get(command);
      const ready = !!cmd && (cmd.enabled ? cmd.enabled(getContext()) : true);
      return [{ label: bar.action.label, run: () => void execute(command), disabled: !ready, title: ready ? undefined : t('common.notAvailableYet') }, dismiss];
    }
    const encodingDoc = bar.encodingDocId;
    if (encodingDoc) {
      return [
        { label: t('bar.saveAsUtf8'), run: () => void documents.saveAsUtf8(encodingDoc) },
        { label: t('bar.saveAs'), run: () => void documents.saveAs(encodingDoc) },
        dismiss,
      ];
    }
    const docId = bar.docId;
    const conflict = bar.conflictDocId;
    if (conflict) {
      return [
        { label: t('bar.keepMine'), run: () => documents.keepMine(conflict) },
        { label: t('bar.loadFromDisk'), run: () => void documents.loadFromDisk(conflict) },
        { label: t('bar.compare'), run: () => void documents.compareWithDisk(conflict) },
      ];
    }
    return docId ? [{ label: t('bar.saveAs'), run: () => void documents.saveAs(docId) }, dismiss] : [dismiss];
  });

  const promptDoc = $derived(documents.prompt ? documents.list.find((d) => d.id === documents.prompt!.docId) : undefined);
</script>

<div class="app" class:zen={ui.zen} inert={documents.prompt !== null || documents.quit !== null || documents.compare !== null || ui.dialog !== null}>
  {#if !ui.zen}
    <TitleBar />
  {/if}
  <!-- Everything below the title bar is inert while the File backstage is up (it has no box of its own). -->
  <div class="rest" inert={backstage.open}>
    {#if !ui.zen}
      <Ribbon />
      <DocTabs />
    {/if}
    {#if ui.gotoLine}
      <GotoBar />
    {/if}
    <InputBar />
    {#if documents.bar}
      <InlineBar tone={documents.bar.tone} message={documents.bar.message} actions={barActions} />
    {/if}
    <div class="body">
      <SidebarHost />
      <main class="surface"><Workspace /></main>
    </div>
    {#if !ui.zen}
      <StatusBar />
    {:else}
      <button type="button" class="leave-zen" onclick={() => void execute('view.exitZen')}>{t('view.exitZen')}</button>
    {/if}
  </div>
  <!-- The backstage is fetched when it is first opened. -->
  {#if backstage.mounted}
    {#await import('./lib/shell/backstage/Backstage.svelte') then m}<m.default />{/await}
  {/if}
</div>
<PopupHost />
<QuickFixHost />
<!-- The palette and quick open are fetched when first opened. -->
{#if picker.kind === 'palette'}
  {#await import('./lib/shell/CommandPalette.svelte') then m}<m.default />{/await}
{:else if picker.kind === 'quick'}
  {#await import('./lib/shell/QuickOpen.svelte') then m}<m.default />{/await}
{/if}
<!-- The Help dialogs are fetched when first opened. -->
{#if ui.dialog === 'guide'}
  {#await import('./lib/shell/dialogs/GuideDialog.svelte') then m}<m.default onclose={() => (ui.dialog = null)} />{/await}
{:else if ui.dialog === 'shortcuts'}
  {#await import('./lib/shell/dialogs/ShortcutsDialog.svelte') then m}<m.default onclose={() => (ui.dialog = null)} />{/await}
{:else if ui.dialog === 'whatsnew'}
  {#await import('./lib/shell/dialogs/WhatsNewDialog.svelte') then m}<m.default onclose={() => (ui.dialog = null)} />{/await}
{:else if ui.dialog === 'privacy'}
  {#await import('./lib/shell/dialogs/PrivacyDialog.svelte') then m}<m.default onclose={() => (ui.dialog = null)} />{/await}
{:else if ui.dialog === 'themeStudio'}
  {#await import('./lib/theme/ThemeStudio.svelte') then m}<m.default onclose={() => (ui.dialog = null)} />{/await}
{/if}

{#if documents.prompt && promptDoc}
  <ConfirmCloseDialog kind={documents.prompt.kind} name={promptDoc.name} onanswer={(a) => documents.answerPrompt(a)} />
{/if}
{#if documents.compare}
  <CompareDialog
    name={documents.compare.name}
    lines={documents.compare.lines}
    readOnly={documents.compare.readOnly}
    onanswer={(choice) => (choice === 'cancel' ? documents.closeCompare() : void documents.resolveCompare(choice))}
  />
{/if}
{#if documents.quit}
  <QuitDialog docs={documents.quit.docs} onanswer={(a, ids) => documents.answerQuit(a, ids)} />
{/if}

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  .rest {
    display: contents;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .surface {
    flex: 1;
    min-height: 0;
    min-width: 0;
  }
  .app {
    position: relative;
  }
  /* Zen: a small way out that appears when the pointer goes to the top right corner (opacity only). */
  .leave-zen {
    position: absolute;
    top: var(--space-4);
    right: var(--space-5);
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    opacity: 0;
    transition: opacity var(--motion-base);
  }
  .leave-zen:hover,
  .leave-zen:focus-visible {
    opacity: 1;
  }
</style>

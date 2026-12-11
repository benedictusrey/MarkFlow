<script lang="ts">
  import { onMount } from 'svelte';
  import { bindKeys } from './lib/commands/keymap';
  import { registerFileCommands } from './lib/commands/builtin/file';
  import Editor from './lib/editor/Editor.svelte';
  import { t } from './lib/i18n/t';
  import { setWindowTitle } from './lib/ipc/api';
  import ConfirmCloseDialog from './lib/shell/ConfirmCloseDialog.svelte';
  import DocTabs from './lib/shell/DocTabs.svelte';
  import InlineBar from './lib/shell/InlineBar.svelte';
  import QuitDialog from './lib/shell/QuitDialog.svelte';
  import { documents } from './lib/state/documents.svelte';
  import { startLifecycle } from './lib/state/lifecycle';

  onMount(() => {
    const offs = [registerFileCommands(), bindKeys(window)];
    let stop: (() => void) | undefined;
    let unmounted = false;
    void startLifecycle().then((s) => (unmounted ? s() : (stop = s)));
    return () => {
      unmounted = true;
      stop?.();
      offs.forEach((off) => off());
    };
  });

  $effect(() => {
    const title = t('app.windowTitle', { name: documents.active.name });
    document.title = title;
    void setWindowTitle(title);
  });

  const barActions = $derived.by(() => {
    const bar = documents.bar;
    if (!bar) return [];
    const dismiss = { label: t('bar.dismiss'), run: () => documents.dismissBar() };
    const docId = bar.docId;
    return docId ? [{ label: t('bar.saveAs'), run: () => void documents.saveAs(docId) }, dismiss] : [dismiss];
  });

  const promptDoc = $derived(documents.prompt ? documents.list.find((d) => d.id === documents.prompt!.docId) : undefined);
</script>

<div class="app" inert={documents.prompt !== null || documents.quit !== null}>
  <DocTabs />
  {#if documents.bar}
    <InlineBar tone={documents.bar.tone} message={documents.bar.message} actions={barActions} />
  {/if}
  <main class="surface"><Editor /></main>
</div>

{#if documents.prompt && promptDoc}
  <ConfirmCloseDialog kind={documents.prompt.kind} name={promptDoc.name} onanswer={(a) => documents.answerPrompt(a)} />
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
  .surface {
    flex: 1;
    min-height: 0;
  }
</style>

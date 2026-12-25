<script lang="ts">
  // The settings file itself. It opens as a document tab; saving that tab loads it again (see App.svelte), and a
  // section that is not valid is named here and runs on its defaults.
  import { onMount } from 'svelte';
  import { t } from '../../../i18n/t';
  import { settingsIssues, settingsPath } from '../../../ipc/api';
  import { documents } from '../../../state/documents.svelte';
  import { noteSettingsFile } from '../../../state/settingsFile';
  import FileCode from '@lucide/svelte/icons/file-code';
  import Action from '../parts/Action.svelte';
  import { closeBackstage } from '../backstageState.svelte';
  import { describeIssues } from '../settingsIssues';

  let issues = $state<string[]>([]);
  onMount(() => void settingsIssues().then((i) => (issues = i), () => {}));

  async function openFile() {
    try {
      const path = await settingsPath();
      noteSettingsFile(path);
      if (await documents.open(path)) closeBackstage();
    } catch {
      documents.bar = { tone: 'error', message: t('prefs.settingsOpenFailed') };
    }
  }
</script>

{#if issues.length}
  <p class="bar" role="alert">{describeIssues(issues)}</p>
{/if}
<p class="note">{t('prefs.advancedNote')}</p>
<div class="bs-group">
  <Action icon={FileCode} label={t('prefs.openSettingsFile')} hint={t('prefs.openSettingsFileHint')} onclick={() => void openFile()} />
</div>

<style>
  .note {
    margin: 0 0 var(--space-6);
    color: var(--text-muted);
  }
  .bar {
    margin: 0 0 var(--space-5);
    padding: var(--space-4) var(--space-5);
    border: 1px solid var(--signal-amber);
    border-radius: var(--radius-dialog);
    background: var(--bg-panel);
  }
</style>

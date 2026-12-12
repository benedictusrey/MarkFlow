<script lang="ts">
  import { getVersion } from '@tauri-apps/api/app';
  import { writeText } from '@tauri-apps/plugin-clipboard-manager';
  import { onMount } from 'svelte';
  import appIcon from '../../../../assets/app-icon.png';
  import { t } from '../../../i18n/t';
  import { aboutInfo } from '../../../ipc/api';
  import { settings } from '../../../state/settings.svelte';
  import Action from '../parts/Action.svelte';
  import { buildHash, diagnosticsText } from '../diagnostics';

  const CHANNEL = 'stable';
  let version = $state('');
  let webview = $state('');
  let os = $state('');
  let copied = $state(false);
  let failed = $state(false);

  onMount(() => {
    void getVersion().then((v) => (version = v), () => {});
    void aboutInfo().then(
      (i) => {
        webview = i.webview;
        os = i.os;
      },
      () => {},
    );
  });

  async function copy() {
    failed = false;
    try {
      await writeText(
        diagnosticsText({ version, build: buildHash(), channel: CHANNEL, webview, os, settings: $state.snapshot(settings) as typeof settings }),
      );
      copied = true;
    } catch {
      copied = false;
      failed = true;
    }
  }
</script>

<div class="page">
  <header>
    <img src={appIcon} alt="" width="72" height="72" />
    <div>
      <p class="name">MarkFlow</p>
      <p class="muted">{t('about.tagline')}</p>
    </div>
  </header>

  <dl class="facts">
    <dt>{t('about.version')}</dt><dd data-about="version">{version}</dd>
    <dt>{t('about.build')}</dt><dd data-about="build">{buildHash()}</dd>
    <dt>{t('about.channel')}</dt><dd>{t('about.channelStable')}</dd>
    <dt>{t('about.webview')}</dt><dd>{webview}</dd>
    <dt>{t('about.os')}</dt><dd>{os}</dd>
  </dl>

  <div class="actions">
    <Action label={t('about.copy')} hint={t('about.copyHint')} onclick={() => void copy()} />
    <Action label={t('about.licences')} hint={t('about.licencesHint')} disabled reason={t('common.notAvailableYet')} onclick={() => {}} />
  </div>
  <p class="status" role="status">{copied ? t('about.copied') : ''}</p>
  {#if failed}<p class="status problem" role="alert">{t('about.copyFailed')}</p>{/if}
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-6);
    max-inline-size: 640px;
  }
  header {
    display: flex;
    align-items: center;
    gap: var(--space-6);
  }
  .name {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: 600;
  }
  .muted {
    margin: 0;
    color: var(--text-muted);
  }
  .facts {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-2) var(--space-8);
    margin: 0;
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .actions {
    display: grid;
    gap: var(--space-2);
  }
  .status {
    min-block-size: 1.4em;
    margin: 0;
    padding-inline: var(--space-5);
    color: var(--signal-teal-ink);
  }
  .problem {
    color: var(--signal-coral-ink);
  }
</style>

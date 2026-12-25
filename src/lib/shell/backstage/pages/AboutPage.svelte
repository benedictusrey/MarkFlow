<script lang="ts">
  import { getVersion } from '@tauri-apps/api/app';
  import { writeText } from '@tauri-apps/plugin-clipboard-manager';
  import { onMount } from 'svelte';
  // 128 px: the 72 px mark stays sharp up to 175 % display scaling (app-icon.png is the 32 px title-bar size).
  import appIcon from '../../../../../src-tauri/icons/128x128.png';
  import { t } from '../../../i18n/t';
  import { aboutInfo, openExternal } from '../../../ipc/api';
  import { settings } from '../../../state/settings.svelte';
  import ClipboardCopy from '@lucide/svelte/icons/clipboard-copy';
  import Scale from '@lucide/svelte/icons/scale';
  import Action from '../parts/Action.svelte';
  import Licences from '../parts/Licences.svelte';
  import { buildHash, diagnosticsText, engineName } from '../diagnostics';

  const CHANNEL = 'stable';
  const AUTHOR_URL = 'https://github.com/benedictusrey';
  let version = $state('');
  let webview = $state('');
  let os = $state('');
  let copied = $state(false);
  let failed = $state(false);
  let showLicences = $state(false);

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

  <dl class="bs-group facts">
    <div>
      <dt>{t('about.author')}</dt>
      <dd data-about="author">
        <a href={AUTHOR_URL} onclick={(e) => { e.preventDefault(); void openExternal(AUTHOR_URL); }}>Benedictus RH</a>
        <span class="muted">({AUTHOR_URL})</span>
      </dd>
    </div>
    <div><dt>{t('about.version')}</dt><dd data-about="version">{version}</dd></div>
    <div><dt>{t('about.build')}</dt><dd data-about="build">{buildHash()}</dd></div>
    <div><dt>{t('about.channel')}</dt><dd>{t('about.channelStable')}</dd></div>
    <div><dt>{t('about.webview', { engine: engineName() })}</dt><dd>{webview}</dd></div>
    <div><dt>{t('about.os')}</dt><dd>{os}</dd></div>
  </dl>

  <div class="bs-group">
    <Action icon={ClipboardCopy} label={t('about.copy')} hint={t('about.copyHint')} onclick={() => void copy()} />
    <Action icon={Scale} label={t('about.licences')} hint={t('about.licencesHint')} onclick={() => (showLicences = !showLicences)} />
  </div>
  <p class="status" role="status">{copied ? t('about.copied') : ''}</p>
  {#if failed}<p class="status problem" role="alert">{t('about.copyFailed')}</p>{/if}
  {#if showLicences}<Licences />{/if}
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-8);
    max-inline-size: 720px;
  }
  header {
    display: flex;
    align-items: center;
    gap: var(--space-7);
  }
  /* The mark fills 80 % of its picture: pulled out so the letter, not the empty edge, lines up with the title. */
  header img {
    margin: -8px 0 -8px -8px;
  }
  .name {
    margin: 0;
    font-size: var(--text-xl);
    font-weight: 600;
    line-height: 1.25;
  }
  .muted {
    margin: 0;
    color: var(--text-muted);
  }
  .facts > div {
    display: grid;
    grid-template-columns: 140px minmax(0, 1fr);
    gap: var(--space-6);
    padding: var(--space-4) var(--space-6);
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
  }
  dd a {
    color: var(--accent);
    text-underline-offset: 0.15em;
  }
  .status {
    margin: 0;
    color: var(--signal-teal-ink);
  }
  .status:empty {
    display: none;
  }
  .problem {
    color: var(--signal-coral-ink);
  }
</style>

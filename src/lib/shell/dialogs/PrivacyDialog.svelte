<script lang="ts">
  import { neverSendOn, hostOf, revoke, setNeverSend, sidecarUnreadable } from '../../ai/gate';
  import { t } from '../../i18n/t';
  import { settings } from '../../state/settings.svelte';
  import DialogShell from '../DialogShell.svelte';

  interface Props {
    onclose: () => void;
  }
  let { onclose }: Props = $props();

  const origins = $derived(settings.ai.acknowledged);
  const never = $derived(neverSendOn());
  const unreadable = $derived(sidecarUnreadable() && !never);
  let box: HTMLInputElement | undefined = $state();
  // Neither on nor off: the setting is not known.
  $effect(() => {
    if (box) box.indeterminate = unreadable;
  });
</script>

<DialogShell title={t('assist.privacy')} titleId="privacy-title" oncancel={onclose} onconfirm={onclose}>
  <p>{t('assist.privacyBody')}</p>
  <h3>{t('assist.privacy.agreed')}</h3>
  {#if origins.length === 0}
    <p class="none">{t('assist.privacy.none')}</p>
  {:else}
    <ul class="origins" aria-label={t('assist.privacy.agreed')}>
      {#each origins as origin (origin)}
        <li>
          <span class="host">{hostOf(origin)}</span>
          <button type="button" aria-label={t('assist.privacy.revokeLabel', { host: hostOf(origin) })} onclick={() => void revoke(origin)}>{t('assist.privacy.revoke')}</button>
        </li>
      {/each}
    </ul>
  {/if}
  <label class="never">
    <input type="checkbox" bind:this={box} checked={never} onchange={(e) => void setNeverSend(e.currentTarget.checked)} />
    <span>{t('assist.neverSend')}</span>
  </label>
  {#if unreadable}
    <p class="none" role="status">{t('assist.neverSendUnreadableHint')}</p>
  {/if}
  <p class="none">{t('assist.neverSendBody')}</p>
  <div class="buttons">
    <button type="button" data-default onclick={onclose}>{t('dialog.close')}</button>
  </div>
</DialogShell>

<style>
  h3 {
    margin: var(--space-5) 0 var(--space-3);
    font-size: var(--text-base);
    font-weight: 600;
  }
  .none {
    color: var(--text-muted);
  }
  .origins {
    margin: 0 0 var(--space-5);
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    padding-block: var(--space-2);
  }
  .host {
    font-family: var(--font-code);
    font-size: var(--text-sm);
  }
  li button {
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    cursor: default;
  }
  .never {
    display: flex;
    gap: var(--space-4);
    align-items: center;
    margin-block: var(--space-4) var(--space-2);
  }
</style>

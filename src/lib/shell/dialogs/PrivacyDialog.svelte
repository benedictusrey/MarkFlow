<script lang="ts">
  import { t } from '../../i18n/t';
  import DialogShell from '../DialogShell.svelte';

  interface Props {
    onclose: () => void;
  }
  let { onclose }: Props = $props();
</script>

<DialogShell title={t('assist.privacy')} titleId="privacy-title" oncancel={onclose} onconfirm={onclose}>
  <p>{t('assist.privacyBody')}</p>
  <div class="buttons">
    <button type="button" data-default onclick={onclose}>{t('dialog.close')}</button>
  </div>
</DialogShell>

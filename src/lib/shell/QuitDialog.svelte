<script lang="ts">
  import { t } from '../i18n/t';
  import type { PromptAnswer } from '../state/documents.svelte';
  import DialogShell from './DialogShell.svelte';

  interface Props {
    docs: Array<{ id: string; name: string }>;
    onanswer: (a: PromptAnswer, checked: string[]) => void;
  }
  let { docs, onanswer }: Props = $props();

  // Everything starts checked.
  // svelte-ignore state_referenced_locally
  let checked = $state(new Set(docs.map((d) => d.id)));

  const toggle = (id: string, on: boolean) => {
    const next = new Set(checked);
    if (on) next.add(id);
    else next.delete(id);
    checked = next;
  };
  const selected = () => docs.filter((d) => checked.has(d.id)).map((d) => d.id);
</script>

<DialogShell
  title={t('dialog.quitTitle', { count: docs.length })}
  titleId="quit-title"
  oncancel={() => onanswer('cancel', [])}
  onconfirm={() => onanswer('save', selected())}
>
  <p>{t('dialog.quitBody')}</p>
  <ul>
    {#each docs as d (d.id)}
      <li>
        <label>
          <input type="checkbox" checked={checked.has(d.id)} onchange={(e) => toggle(d.id, e.currentTarget.checked)} />
          <span>{d.name}</span>
        </label>
      </li>
    {/each}
  </ul>
  <div class="buttons">
    <button type="button" data-default onclick={() => onanswer('save', selected())}>{t('dialog.save')}</button>
    <button type="button" onclick={() => onanswer('discard', [])}>{t('dialog.dontSave')}</button>
    <button type="button" onclick={() => onanswer('cancel', [])}>{t('dialog.cancel')}</button>
  </div>
</DialogShell>

<style>
  ul {
    margin: 0 0 var(--space-6);
    padding: 0;
    list-style: none;
    max-height: 200px;
    overflow: auto;
  }
  label {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-2) 0;
    cursor: pointer;
  }
  input {
    accent-color: var(--accent);
  }
</style>

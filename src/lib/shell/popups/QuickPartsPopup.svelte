<script lang="ts">
  // Quick Parts: pieces of text kept under a name, put in at the caret. The selection can become a new one.
  import { activeEditor, runEditorCommand } from '../../editor/active';
  import { insertAtCaret } from '../../editor/inserts';
  import { expandPart } from '../../editor/quickParts';
  import { t } from '../../i18n/t';
  import { documents } from '../../state/documents.svelte';
  import { settings, update, type QuickPart } from '../../state/settings.svelte';
  import { openInputBar } from '../../state/ui.svelte';
  import Icon from '../Icon.svelte';

  interface Props {
    done: () => void;
  }
  let { done }: Props = $props();

  const parts = $derived(settings.writing.quickParts);
  const view = activeEditor()?.view;
  const selected = view ? view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to) : '';

  const keep = (quickParts: QuickPart[]) => void update({ writing: { quickParts } }).catch(() => {});

  function insert(p: QuickPart) {
    done();
    runEditorCommand(insertAtCaret(expandPart(p.text, new Date(), documents.active.name.replace(/\.(md|markdown|mdown|mkd|txt)$/i, ''))));
    activeEditor()?.focus();
  }

  function save() {
    done();
    openInputBar({
      kind: 'quickPart',
      title: t('quickParts.save'),
      submitLabel: t('quickParts.saveButton'),
      fields: [{ id: 'name', label: t('quickParts.name'), value: selected.trim().split('\n')[0]!.replace(/^#+\s*/, '').slice(0, 40) }],
      validate: (v) => (v.name?.trim() ? null : t('quickParts.nameMissing')),
      // The same name replaces the one that was there.
      submit: (v) => keep([...settings.writing.quickParts.filter((p) => p.name !== v.name!.trim()), { name: v.name!.trim(), text: selected }]),
    });
  }
</script>

<div class="parts">
  {#if parts.length === 0}<p>{t('quickParts.none')}</p>{/if}
  <ul>
    {#each parts as p (p.name)}
      <li>
        <button type="button" class="part" title={p.text.slice(0, 300)} onclick={() => insert(p)}>{p.name}</button>
        <button type="button" class="remove" aria-label={t('quickParts.remove', { name: p.name })} title={t('quickParts.remove', { name: p.name })} onclick={() => keep(parts.filter((x) => x.name !== p.name))}><Icon name="x" size={14} /></button>
      </li>
    {/each}
  </ul>
  <button type="button" class="save" disabled={selected.trim() === ''} onclick={save}>{t('quickParts.save')}</button>
  <p>{t('quickParts.hint')}</p>
</div>

<style>
  .parts {
    display: grid;
    gap: var(--space-2);
    inline-size: 280px;
  }
  ul {
    max-block-size: 280px;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  li {
    display: flex;
  }
  p {
    margin: 0;
    padding: var(--space-2) var(--space-4);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  button {
    padding: var(--space-3) var(--space-4);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  button:hover:enabled {
    background: var(--bg-panel);
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  button:disabled,
  .remove {
    color: var(--text-muted);
  }
  .part {
    flex: 1;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .save {
    border-block-start: 1px solid var(--border-subtle);
    border-start-start-radius: 0;
    border-start-end-radius: 0;
  }
</style>

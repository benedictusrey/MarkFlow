<script lang="ts">
  // Preferences, AI providers: the saved profiles, which one does quick and which quality work, and an editor for
  // one profile at a time. Keys are typed in the editor and go straight to the system keychain.
  import { onMount } from 'svelte';
  import { aiErrorMessage, aiPresets, aiProfileDelete, aiProfilesList, type Preset, type ProfileView } from '../../../ai/api';
  import { t } from '../../../i18n/t';
  import { loadSettings, settings, update } from '../../../state/settings.svelte';
  import ProfileEditor from './ProfileEditor.svelte';

  let presets = $state<Preset[]>([]);
  let profiles = $state<ProfileView[]>([]);
  let loading = $state(true);
  let error = $state('');
  /** The profile being edited (a draft with an empty id when it is new). */
  let editing = $state<ProfileView | null>(null);
  /** Changes when an editor is opened, so a save inside it does not rebuild it. */
  let editKey = $state(0);
  let confirming = $state<string | null>(null);
  let addPreset = $state('anthropic');

  const presetOf = (id: string): Preset => presets.find((p) => p.id === id) ?? presets.find((p) => p.custom) ?? presets[0]!;

  onMount(() => {
    void (async () => {
      try {
        [presets, profiles] = await Promise.all([aiPresets(), aiProfilesList()]);
        addPreset = presets[0]?.id ?? 'anthropic';
      } catch (e) {
        error = t('ai.editor.loadFailed', { reason: aiErrorMessage(e) });
      } finally {
        loading = false;
      }
    })();
  });

  function edit(p: ProfileView) {
    editKey++;
    editing = p;
  }

  function startNew() {
    const p = presetOf(addPreset);
    editKey++;
    editing = {
      id: '',
      name: p.custom ? '' : p.name,
      preset: p.id,
      wire: p.wire,
      baseUrl: p.baseUrl,
      model: p.defaultModel,
      auth: { kind: p.auth },
      keyRef: null,
      extraHeaders: {},
      extraBody: null,
      fallbacks: p.wire === 'anthropicMessages',
      hasKey: false,
    };
  }

  async function saved(view: ProfileView) {
    const known = profiles.some((p) => p.id === view.id);
    profiles = known ? profiles.map((p) => (p.id === view.id ? view : p)) : [...profiles, view];
    editing = view;
    // The first provider does both jobs until the user decides otherwise.
    if (!known) {
      const patch: Record<string, string> = {};
      if (!settings.ai.quickProfile) patch.quickProfile = view.id;
      if (!settings.ai.qualityProfile) patch.qualityProfile = view.id;
      if (Object.keys(patch).length) await update({ ai: patch }).catch(() => {});
    }
  }

  async function remove(id: string) {
    try {
      await aiProfileDelete(id);
      profiles = profiles.filter((p) => p.id !== id);
      if (editing?.id === id) editing = null;
      confirming = null;
      // Deleting clears the Quick or Quality assignment that pointed at it.
      await loadSettings();
    } catch (e) {
      error = t('ai.editor.deleteFailed', { reason: aiErrorMessage(e) });
    }
  }

  const assign = (which: 'quickProfile' | 'qualityProfile', id: string) => void update({ ai: { [which]: id === '' ? null : id } });
</script>

<p class="hint">{t('ai.intro')}</p>

{#if error}<p class="error" role="alert">{error}</p>{/if}

<fieldset aria-busy={loading}>
  <legend>{t('ai.assign.legend')}</legend>
  <div class="bs-group bs-rows">
  {#each [['quickProfile', t('ai.assign.quick')], ['qualityProfile', t('ai.assign.quality')]] as [which, label] (which)}
    <label class="assign">
      <span>{label}</span>
      <select
        disabled={profiles.length === 0}
        value={settings.ai[which as 'quickProfile' | 'qualityProfile'] ?? ''}
        onchange={(e) => assign(which as 'quickProfile' | 'qualityProfile', e.currentTarget.value)}
      >
        <option value="">{t('ai.assign.none')}</option>
        {#each profiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      </select>
    </label>
  {/each}
  </div>
</fieldset>

<fieldset>
  <legend>{t('ai.profiles.legend')}</legend>
  {#if !loading && profiles.length === 0}
    <p class="hint">{t('ai.profiles.empty')}</p>
  {:else}
    <ul class="bs-group">
      {#each profiles as p (p.id)}
        <li class:current={editing?.id === p.id} aria-current={editing?.id === p.id ? 'true' : undefined}>
          <div class="who">
            <span class="name">{p.name}</span>
            <span class="meta">{t(p.model ? 'ai.profile.metaModel' : 'ai.profile.metaNoModel', { preset: presetOf(p.preset).name, model: p.model, key: p.auth.kind === 'none' ? t('ai.profile.noKeyNeeded') : p.hasKey ? t('ai.profile.keySaved') : t('ai.profile.noKey') })}</span>
          </div>
          {#if confirming === p.id}
            <span class="confirm" role="group" aria-label={t('ai.profile.deleteConfirm', { name: p.name })}>
              <span>{t('ai.profile.deleteConfirm', { name: p.name })}</span>
              <button type="button" class="danger" onclick={() => void remove(p.id)}>{t('ai.profile.deleteYes')}</button>
              <button type="button" onclick={() => (confirming = null)}>{t('ai.profile.deleteKeep')}</button>
            </span>
          {:else}
            <span class="actions">
              <button type="button" aria-label={t('ai.profile.editNamed', { name: p.name })} onclick={() => edit(p)}>{t('ai.profile.edit')}</button>
              <button type="button" class="danger" aria-label={t('ai.profile.deleteNamed', { name: p.name })} onclick={() => (confirming = p.id)}>{t('ai.profile.delete')}</button>
            </span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</fieldset>

<fieldset>
  <legend>{t('ai.add.legend')}</legend>
  <div class="add">
    <label>
      <span>{t('ai.add.preset')}</span>
      <select bind:value={addPreset} disabled={presets.length === 0}>
        {#each presets as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      </select>
    </label>
    <button type="button" disabled={presets.length === 0} onclick={startNew}>{t('ai.add.button')}</button>
  </div>
</fieldset>

{#if editing}
  {#key editKey}
    <ProfileEditor profile={editing} preset={presetOf(editing.preset)} onsaved={(v) => void saved(v)} onclose={() => (editing = null)} />
  {/key}
{/if}

<style>
  fieldset {
    min-inline-size: 0;
    margin: var(--space-8) 0 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    margin-block-end: var(--space-4);
    font-size: var(--text-md);
    font-weight: 600;
  }
  .hint {
    margin: 0 0 var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .error {
    margin: 0 0 var(--space-4);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--signal-coral);
    border-radius: var(--radius-control);
    color: var(--signal-coral-ink);
  }
  .assign,
  .add label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    min-block-size: 48px;
  }
  .add {
    display: flex;
    align-items: center;
    gap: var(--space-5);
  }
  .add label {
    justify-content: flex-start;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    padding: var(--space-4) var(--space-6);
  }
  li.current {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
  .who {
    display: grid;
    min-inline-size: 0;
  }
  .name {
    overflow-wrap: anywhere;
  }
  .meta {
    color: var(--text-muted);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
  .actions,
  .confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }
  select {
    block-size: 32px;
    padding: 0 var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  select:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  button {
    block-size: 32px;
    padding: 0 var(--space-6);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    cursor: default;
  }
  button:hover:not(:disabled) {
    border-color: var(--accent);
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  button:disabled {
    background: transparent;
    color: var(--text-muted);
    opacity: 0.6;
  }
  .danger {
    color: var(--signal-coral-ink);
  }
</style>

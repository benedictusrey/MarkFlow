<script lang="ts">
  // One provider profile: its address, model, key and extras, with Test connection. The key is typed here and sent
  // once to the backend; afterwards only "Key saved" is shown.
  import { untrack } from 'svelte';
  import {
    acceptsFallbacks,
    aiErrorMessage,
    aiKeyClear,
    aiModels,
    aiProfileSave,
    aiTest,
    checkExtraBody,
    checkExtraHeaders,
    type Auth,
    type ModelInfo,
    type Preset,
    type Profile,
    type ProfileView,
  } from '../../../ai/api';
  import { t } from '../../../i18n/t';
  import ChoiceRow from './ChoiceRow.svelte';
  import ToggleRow from './ToggleRow.svelte';

  interface Props {
    /** The profile to edit; an empty `id` means it is new and not saved yet. */
    profile: ProfileView;
    preset: Preset;
    onsaved: (saved: ProfileView) => void;
    onclose: () => void;
  }
  let { profile, preset, onsaved, onclose }: Props = $props();

  type AuthKind = 'default' | 'header' | 'none';
  const initial = untrack(() => profile);
  const uid = `ai-${Math.random().toString(36).slice(2)}`;

  let saved = $state<ProfileView>(initial);
  let name = $state(initial.name);
  let baseUrl = $state(initial.baseUrl);
  let model = $state(initial.model);
  let wire = $state(initial.wire);
  let authKind = $state<AuthKind>(initial.auth.kind);
  let authHeader = $state(initial.auth.kind === 'header' ? initial.auth.name : '');
  let headersText = $state(Object.keys(initial.extraHeaders).length ? JSON.stringify(initial.extraHeaders, null, 2) : '');
  let bodyText = $state(initial.extraBody ? JSON.stringify(initial.extraBody, null, 2) : '');
  let fallbacks = $state(initial.fallbacks);
  let newKey = $state('');
  let replacing = $state(false);
  let confirmRemove = $state(false);

  let models = $state<ModelInfo[]>([]);
  let busy = $state<'' | 'save' | 'test' | 'fetch'>('');
  let note = $state<{ tone: 'ok' | 'error'; text: string } | null>(null);
  let testResult = $state<{ tone: 'ok' | 'error'; lines: string[] } | null>(null);

  const isNew = $derived(saved.id === '');
  const fixedUrl = $derived(!preset.custom && !preset.local);
  const keyNeeded = $derived(authKind !== 'none');
  /** The saved key is tied to the address, kind of service and way of sending it; changing one drops it on save. */
  const originOf = (u: string) => {
    try {
      return new URL(u.trim()).origin;
    } catch {
      return u.trim();
    }
  };
  const bindingChanged = $derived(
    !isNew && saved.hasKey && (originOf(baseUrl) !== originOf(saved.baseUrl) || wire !== saved.wire || authKind !== saved.auth.kind || (authKind === 'header' && authHeader.trim().toLowerCase() !== (saved.auth.kind === 'header' ? saved.auth.name.toLowerCase() : ''))),
  );
  const showKeyInput = $derived(keyNeeded && (!saved.hasKey || replacing || bindingChanged));
  const showFallbacks = $derived(wire === 'anthropicMessages' && acceptsFallbacks(model.trim()));

  const headerMessages = {
    notObject: t('ai.json.notObject'),
    notText: t('ai.json.notText'),
    replaces: (n: string) => t('ai.json.replacesHeader', { name: n }),
    credential: (n: string) => t('ai.json.credentialHeader', { name: n }),
    invalid: (reason: string) => t('ai.json.invalid', { reason }),
  };
  const bodyMessages = {
    notObject: t('ai.json.notObject'),
    replaces: (n: string) => t('ai.json.replacesBody', { name: n }),
    invalid: (reason: string) => t('ai.json.invalid', { reason }),
  };
  const headersCheck = $derived(preset.custom ? checkExtraHeaders(headersText, authKind === 'header' ? authHeader.trim() : null, headerMessages) : ({ ok: true, value: {} } as const));
  const bodyCheck = $derived(preset.custom ? checkExtraBody(bodyText, bodyMessages) : ({ ok: true, value: null } as const));

  function auth(): Auth {
    if (authKind === 'header') return { kind: 'header', name: authHeader.trim() };
    return { kind: authKind };
  }

  function build(): Profile {
    return {
      id: saved.id,
      name: name.trim(),
      preset: saved.preset,
      wire,
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      auth: auth(),
      keyRef: saved.keyRef,
      extraHeaders: headersCheck.ok ? headersCheck.value : {},
      extraBody: bodyCheck.ok ? bodyCheck.value : null,
      fallbacks,
    };
  }

  function same(a: Profile, b: Profile): boolean {
    return JSON.stringify([a.name, a.wire, a.baseUrl, a.model, a.auth, a.extraHeaders, a.extraBody, a.fallbacks]) === JSON.stringify([b.name, b.wire, b.baseUrl, b.model, b.auth, b.extraHeaders, b.extraBody, b.fallbacks]);
  }

  const dirty = $derived(isNew || newKey.trim() !== '' || !same(build(), saved));
  const problem = $derived(
    name.trim() === '' ? t('ai.editor.needName') : baseUrl.trim() === '' ? t('ai.editor.needUrl') : !headersCheck.ok ? headersCheck.message : !bodyCheck.ok ? bodyCheck.message : null,
  );
  const canAct = $derived(!isNew && !dirty && busy === '');

  async function save() {
    if (problem) {
      note = { tone: 'error', text: problem };
      return;
    }
    busy = 'save';
    note = null;
    try {
      const key = newKey.trim();
      const view = await aiProfileSave(build(), key === '' ? null : key);
      newKey = '';
      replacing = false;
      saved = view;
      note = { tone: 'ok', text: t('ai.editor.saved') };
      onsaved(view);
    } catch (e) {
      note = { tone: 'error', text: t('ai.editor.saveFailed', { reason: aiErrorMessage(e) }) };
    } finally {
      busy = '';
    }
  }

  async function removeKey() {
    busy = 'save';
    try {
      const view = await aiKeyClear(saved.id);
      saved = { ...saved, hasKey: view.hasKey };
      replacing = false;
      note = { tone: 'ok', text: t('ai.key.removed') };
      onsaved(saved);
    } catch (e) {
      note = { tone: 'error', text: t('ai.editor.saveFailed', { reason: aiErrorMessage(e) }) };
    } finally {
      busy = '';
    }
  }

  async function fetchModels() {
    busy = 'fetch';
    note = null;
    try {
      models = await aiModels(saved.id);
      note = { tone: 'ok', text: models.length ? t('ai.model.fetched', { count: models.length }) : t('ai.model.fetchedNone') };
    } catch (e) {
      note = { tone: 'error', text: t('ai.editor.fetchFailed', { reason: aiErrorMessage(e) }) };
    } finally {
      busy = '';
    }
  }

  async function runTest() {
    busy = 'test';
    testResult = null;
    try {
      const r = await aiTest(saved.id);
      if (r.models.length) models = r.models;
      const lines = [r.modelsError === null ? t('ai.test.ok', { ms: r.latencyMs, count: r.modelCount }) : t('ai.test.okNoList', { ms: r.latencyMs, reason: r.modelsError })];
      lines.push(r.reply ? t('ai.test.reply', { reply: r.reply }) : t('ai.test.noReply'));
      testResult = { tone: 'ok', lines };
    } catch (e) {
      testResult = { tone: 'error', lines: [t('ai.test.failed', { reason: aiErrorMessage(e) })] };
    } finally {
      busy = '';
    }
  }
</script>

<form class="editor" onsubmit={(e) => { e.preventDefault(); void save(); }} aria-label={isNew ? t('ai.editor.newTitle') : saved.name}>
  <label class="field">
    <span>{t('ai.field.name')}</span>
    <input type="text" bind:value={name} autocomplete="off" />
  </label>

  {#if preset.custom}
    <ChoiceRow
      label={t('ai.field.wire')}
      value={wire}
      options={[
        { value: 'openAiChat', label: t('ai.wire.openAiChat') },
        { value: 'anthropicMessages', label: t('ai.wire.anthropicMessages') },
      ]}
      onchange={(w) => (wire = w)}
    />
  {/if}

  <div class="field">
    <label for="{uid}-url">{t('ai.field.baseUrl')}</label>
    <input id="{uid}-url" type="text" bind:value={baseUrl} readonly={fixedUrl} aria-describedby={fixedUrl ? `${uid}-url-hint` : undefined} autocomplete="off" spellcheck="false" />
    {#if fixedUrl}<span class="hint" id="{uid}-url-hint">{t('ai.field.baseUrlFixed')}</span>{/if}
  </div>

  <div class="field">
    <label for="{uid}-model">{t('ai.field.model')}</label>
    <div class="inline">
      <input id="{uid}-model" type="text" bind:value={model} list="{uid}-models" autocomplete="off" spellcheck="false" aria-describedby="{uid}-model-hint" />
      <datalist id="{uid}-models">
        {#each models as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
      </datalist>
      <button type="button" disabled={!canAct} title={!canAct && busy === '' ? t('ai.editor.saveFirst') : undefined} onclick={() => void fetchModels()}>
        {busy === 'fetch' ? t('ai.model.fetching') : t('ai.model.fetch')}
      </button>
    </div>
    <span class="hint" id="{uid}-model-hint">{t('ai.field.modelHint')}</span>
  </div>

  {#if preset.custom}
    <ChoiceRow
      label={t('ai.field.auth')}
      value={authKind}
      options={[
        { value: 'default', label: t('ai.auth.default') },
        { value: 'header', label: t('ai.auth.header') },
        { value: 'none', label: t('ai.auth.none') },
      ]}
      onchange={(k) => (authKind = k)}
    />
    {#if authKind === 'header'}
      <label class="field">
        <span>{t('ai.field.authHeader')}</span>
        <input type="text" bind:value={authHeader} autocomplete="off" spellcheck="false" />
      </label>
    {/if}
  {/if}

  {#if keyNeeded}
    <div class="field">
      {#if showKeyInput}
        <label for="{uid}-key">{t('ai.field.key')}</label>
        <input id="{uid}-key" type="password" bind:value={newKey} autocomplete="off" spellcheck="false" placeholder={t('ai.key.placeholderNew')} aria-describedby="{uid}-key-hint" />
        <span class="hint" id="{uid}-key-hint">{t('ai.key.hint')}</span>
      {:else}
        <span class="label">{t('ai.field.key')}</span>
        <div class="inline">
          <span class="saved">{t('ai.key.saved')}</span>
          <button type="button" onclick={() => (replacing = true)}>{t('ai.key.replace')}</button>
          {#if confirmRemove}
            <span class="confirm" role="group" aria-label={t('ai.key.removeConfirm', { name: saved.name })}>
              <span>{t('ai.key.removeConfirm', { name: saved.name })}</span>
              <button type="button" class="danger" disabled={busy !== ''} onclick={() => { confirmRemove = false; void removeKey(); }}>{t('ai.key.removeYes')}</button>
              <button type="button" onclick={() => (confirmRemove = false)}>{t('ai.key.removeKeep')}</button>
            </span>
          {:else}
            <button type="button" class="danger" disabled={busy !== ''} onclick={() => (confirmRemove = true)}>{t('ai.key.remove')}</button>
          {/if}
        </div>
      {/if}
      {#if bindingChanged}<span class="hint">{t('ai.key.willClear')}</span>{/if}
      {#if replacing && saved.hasKey && !bindingChanged}
        <button type="button" class="link" onclick={() => { replacing = false; newKey = ''; }}>{t('ai.editor.cancel')}</button>
      {/if}
    </div>
  {:else}
    <p class="hint">{t('ai.profile.noKeyNeeded')}</p>
  {/if}

  {#if preset.custom}
    <div class="field">
      <label for="{uid}-headers">{t('ai.field.extraHeaders')}</label>
      <textarea id="{uid}-headers" rows="3" spellcheck="false" bind:value={headersText} aria-invalid={!headersCheck.ok} aria-describedby="{uid}-headers-err"></textarea>
      <span class="hint">{t('ai.field.extraHeadersHint')}</span>
      <span class="error" id="{uid}-headers-err">{#if !headersCheck.ok}{headersCheck.message}{/if}</span>
    </div>
    <div class="field">
      <label for="{uid}-body">{t('ai.field.extraBody')}</label>
      <textarea id="{uid}-body" rows="3" spellcheck="false" bind:value={bodyText} aria-invalid={!bodyCheck.ok} aria-describedby="{uid}-body-err"></textarea>
      <span class="error" id="{uid}-body-err">{#if !bodyCheck.ok}{bodyCheck.message}{/if}</span>
    </div>
  {/if}

  {#if showFallbacks}
    <ToggleRow label={t('ai.fallbacks.label')} hint={t('ai.fallbacks.hint')} checked={fallbacks} onchange={(on) => (fallbacks = on)} />
  {/if}

  <div class="buttons">
    <button type="submit" class="primary" disabled={busy !== '' || !dirty}>{busy === 'save' ? t('ai.editor.saving') : t('ai.editor.save')}</button>
    <button type="button" disabled={!canAct} title={!canAct && busy === '' ? t('ai.editor.saveFirst') : undefined} onclick={() => void runTest()}>
      {busy === 'test' ? t('ai.test.running') : t('ai.test.button')}
    </button>
    <button type="button" onclick={onclose}>{dirty ? t('ai.editor.cancel') : t('ai.editor.close')}</button>
  </div>

  <p class="note" class:bad={note?.tone === 'error'} role={note?.tone === 'error' ? 'alert' : 'status'}>{note?.text ?? ''}</p>
  <div class="result" class:bad={testResult?.tone === 'error'} role={testResult?.tone === 'error' ? 'alert' : 'status'} aria-busy={busy === 'test'}>
    {#each testResult?.lines ?? [] as line, i (i)}<p>{line}</p>{/each}
  </div>
</form>

<style>
  .editor {
    display: grid;
    gap: var(--space-4);
    padding: var(--space-5) 0;
  }
  .field {
    display: grid;
    gap: var(--space-2);
  }
  .field > span:first-child,
  .field > label,
  .label {
    color: var(--text-primary);
  }
  .confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }
  .inline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }
  input[type='text'],
  input[type='password'],
  textarea {
    inline-size: 100%;
    max-inline-size: 460px;
    box-sizing: border-box;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  .inline input {
    flex: 1 1 240px;
    inline-size: auto;
  }
  textarea {
    font-family: var(--font-code);
    font-size: var(--text-sm);
    resize: vertical;
  }
  input[readonly] {
    background: var(--bg-panel);
    color: var(--text-muted);
  }
  input:focus-visible,
  textarea:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  textarea[aria-invalid='true'] {
    border-color: var(--signal-coral);
  }
  .hint,
  .note,
  .result p {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .error {
    min-block-size: 0;
    color: var(--signal-coral-ink);
    font-size: var(--text-sm);
  }
  .saved {
    color: var(--signal-teal-ink);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-block-start: var(--space-3);
  }
  button {
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    cursor: default;
  }
  button:hover:not(:disabled) {
    background: var(--bg-panel);
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  button:disabled {
    color: var(--text-muted);
    opacity: 0.6;
  }
  .primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--text-on-accent);
  }
  .primary:hover:not(:disabled) {
    background: var(--accent);
    opacity: 0.85;
  }
  .danger {
    color: var(--signal-coral-ink);
  }
  .link {
    justify-self: start;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent);
    text-decoration: underline;
  }
  .note.bad,
  .result.bad p {
    color: var(--signal-coral-ink);
  }
  .result:not(.bad) p:first-child:not(:empty) {
    color: var(--signal-teal-ink);
  }
</style>

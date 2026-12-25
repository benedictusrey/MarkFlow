<script lang="ts">
  // Preferences, Suggestions: how much the editor says (A7 rule 8), which kinds are on, and the rules turned off.
  import { t } from '../../../i18n/t';
  import { setKindEnabled, turnRuleBackOn } from '../../../suggest/actions';
  import { SUGGESTION_KINDS } from '../../../suggest/types';
  import { settings, update, type Intensity } from '../../../state/settings.svelte';
  import ChoiceRow from './ChoiceRow.svelte';
  import ToggleRow from './ToggleRow.svelte';

  const on = (kind: (typeof SUGGESTION_KINDS)[number]) => (kind === 'spelling' ? settings.suggestions.kinds.spelling && settings.suggestions.spelling : settings.suggestions.kinds[kind]);
</script>

<div class="bs-group bs-rows">
  <ChoiceRow
    label={t('prefs.suggestionLevel')}
    value={settings.suggestions.intensity}
    options={[
      { value: 'off', label: t('review.intensityOff') },
      { value: 'quiet', label: t('review.intensityQuiet') },
      { value: 'helpful', label: t('review.intensityHelpful') },
    ] satisfies Array<{ value: Intensity; label: string }>}
    onchange={(intensity) => void update({ suggestions: { intensity } })}
  />
</div>
<p class="hint">{t('prefs.suggestionLevelHint')}</p>

<fieldset>
  <legend>{t('prefs.suggestionKinds')}</legend>
  <div class="bs-group bs-rows">
    {#each SUGGESTION_KINDS as kind (kind)}
      <ToggleRow label={t(`suggest.kind.${kind}`)} checked={on(kind)} onchange={(checked) => void setKindEnabled(kind, checked)} />
    {/each}
  </div>
</fieldset>

<fieldset>
  <legend>{t('prefs.turnedOffRules')}</legend>
  {#if settings.suggestions.disabledRules.length === 0}
    <p class="hint">{t('prefs.noTurnedOffRules')}</p>
  {:else}
    <ul class="bs-group bs-rows">
      {#each settings.suggestions.disabledRules as rule (rule)}
        <li>
          <span class="rule">{rule}</span>
          <button type="button" onclick={() => void turnRuleBackOn(rule)}>{t('prefs.turnBackOn')}</button>
        </li>
      {/each}
    </ul>
  {/if}
</fieldset>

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
    margin: var(--space-4) 0 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    min-block-size: 44px;
  }
  .rule {
    font-family: var(--font-code);
    font-size: var(--text-sm);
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
  button:hover {
    border-color: var(--accent);
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>

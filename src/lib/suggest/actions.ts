// What the quick-fix menu, the Review pane and the Review tab do with a diagnostic or a kind. The ones that change
// the text act on the editor in one transaction; the ones that remember something write the settings or the sidecar.
import { activeEditor } from '../editor/active';
import { applyAll, applyFix, findDiagnostic, ignoreOnce } from '../editor/diagnostics';
import { spellAdd } from '../ipc/suggest';
import { forgetChecked } from './native';
import { settings, update } from '../state/settings.svelte';
import { docPath, ignores } from './engine.svelte';
import { notifySourcesChanged } from './sources';
import type { DiagKind, SuggestionKind } from './types';

/** Switch a kind on or off. Spelling has two switches (the Review tab's and the kind's); they move together. */
export function setKindEnabled(kind: SuggestionKind, on: boolean): Promise<void> {
  return update({ suggestions: kind === 'spelling' ? { spelling: on, kinds: { spelling: on } } : { kinds: { [kind]: on } } });
}

export const turnOffRule = (rule: string): Promise<void> => {
  const rules = settings.suggestions.disabledRules;
  return rules.includes(rule) ? Promise.resolve() : update({ suggestions: { disabledRules: [...rules, rule] } });
};

export const turnRuleBackOn = (rule: string): Promise<void> => update({ suggestions: { disabledRules: settings.suggestions.disabledRules.filter((r) => r !== rule) } });

export function ignoreRuleInDocument(docId: string, rule: string): Promise<void> {
  return ignores.ignoreRule(docId, docPath(docId), rule);
}

export function turnRuleBackOnInDocument(docId: string, rule: string): Promise<void> {
  return ignores.unignoreRule(docId, docPath(docId), rule);
}

/** Apply fix `index` of the diagnostic `id` in the editor on screen. */
export function fix(id: number, index = 0): boolean {
  const ed = activeEditor();
  return !!ed && applyFix(ed.view, id, index);
}

export function fixAllOfKind(kind: DiagKind): number {
  const ed = activeEditor();
  return ed ? applyAll(ed.view, kind) : 0;
}

export function ignoreThisOnce(id: number): boolean {
  const ed = activeEditor();
  return !!ed && ignoreOnce(ed.view, id);
}

/** The rule of a diagnostic on screen, for the actions that need only that. */
export function ruleOf(id: number): string | null {
  const ed = activeEditor();
  return ed ? (findDiagnostic(ed.view.state, id)?.rule ?? null) : null;
}

/** Add a word to MarkFlow's own dictionary (not the system's), then look at the document again so its underlines go. */
export async function addWordToDictionary(word: string): Promise<void> {
  await spellAdd(word);
  forgetChecked();
  notifySourcesChanged();
}

/** Choose the language spelling is checked in (a tag, or `auto`). */
export const setSpellingLanguage = (tag: string): Promise<void> => update({ suggestions: { spellingLanguage: tag } });

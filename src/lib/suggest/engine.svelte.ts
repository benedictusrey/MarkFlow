// What the editor's suggestion extension needs from the rest of the app: which kinds and rules are on (from the
// settings), the per-document ignores, where a document lives on disk, and a way to tell the Review pane that the
// list changed. Kept apart from the extension so the extension stays plain CodeMirror.
import { untrack } from 'svelte';
import { settings } from '../state/settings.svelte';
import { createIgnoreStore } from './ignores';
import { kindEnabled, type KindSwitches } from './policy';
import { SUGGESTION_KINDS, type Diagnostic, type SuggestionKind } from './types';

export const ignores = createIgnoreStore();

/** The kinds as the settings have them; spelling needs the Review tab's Spelling switch as well. */
export function kindSwitches(): KindSwitches {
  const s = settings.suggestions;
  return { ...s.kinds, spelling: s.kinds.spelling && s.spelling };
}

export const suggestionEnabled = (kind: SuggestionKind): boolean => kindEnabled(settings.suggestions.intensity, kindSwitches(), kind);
export const ruleTurnedOff = (rule: string): boolean => settings.suggestions.disabledRules.includes(rule);

/** May this diagnostic show in the document `docId`? */
export function diagnosticAllowed(docId: string, d: Pick<Diagnostic, 'kind' | 'rule'>): boolean {
  return suggestionEnabled(d.kind) && !ruleTurnedOff(d.rule) && !ignores.isIgnored(docId, d.rule);
}

/** What a document's suggestions were judged under: if it is the same later, they still stand. */
export function suggestionConfigKey(docId: string, sourceIds: string[] = []): string {
  const s = settings.suggestions;
  return [SUGGESTION_KINDS.map((k) => (suggestionEnabled(k) ? 1 : 0)).join(''), s.disabledRules.join(','), [...ignores.rules(docId)].sort().join(','), sourceIds.join(',')].join('|');
}

// ---- Where a document lives -------------------------------------------------------------------------------

let pathOf: (docId: string) => string | null = () => null;
/** The app tells the engine how to find the file of a document (null: untitled). */
export function setDocPathProvider(fn: (docId: string) => string | null): void {
  pathOf = fn;
}
export const docPath = (docId: string): string | null => pathOf(docId);

// ---- Settings changes -------------------------------------------------------------------------------------

const settingListeners = new Set<() => void>();
let stopWatching: (() => void) | null = null;

/** Called when the level, a kind, the spelling language or a turned-off rule changes. */
export function onSuggestionSettings(cb: () => void): () => void {
  settingListeners.add(cb);
  if (!stopWatching) {
    stopWatching = $effect.root(() => {
      let first = true;
      $effect(() => {
        const s = settings.suggestions;
        void [s.intensity, s.spellingLanguage, s.spelling, s.kinds.spelling, s.kinds.style, s.kinds.hygiene, s.kinds.completions, s.kinds.ai, s.disabledRules.join('\n')];
        if (first) {
          first = false;
          return;
        }
        untrack(() => [...settingListeners].forEach((fn) => fn()));
      });
    });
  }
  return () => {
    settingListeners.delete(cb);
    // Nobody is listening: the watcher goes too (it starts again with the next listener).
    if (settingListeners.size === 0) disposeSuggestionWatcher();
  };
}

/** Stop watching the settings (the last listener left, a test ended, or the module is being replaced). */
export function disposeSuggestionWatcher(): void {
  stopWatching?.();
  stopWatching = null;
}

import.meta.hot?.dispose(() => {
  disposeSuggestionWatcher();
  settingListeners.clear();
});

// ---- Telling the Review pane ------------------------------------------------------------------------------

let publishHook: ((view: unknown) => void) | null = null;
/** The Review store registers here; the extension calls `published` whenever its list may have changed. */
export function setPublishHook(fn: ((view: unknown) => void) | null): void {
  publishHook = fn;
}
export const published = (view: unknown): void => publishHook?.(view);

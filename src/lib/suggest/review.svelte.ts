// What the Review pane and the status bar show: the diagnostics of the document on screen. The editor extension
// tells this store when its list may have changed; the store reads it from the editor then.
import { activeEditor, subscribeActive } from '../editor/active';
import { diagnosticList, type DiagItem } from '../editor/diagnostics';
import { settings } from '../state/settings.svelte';
import { setPublishHook } from './engine.svelte';

export const review = $state<{ items: DiagItem[]; docId: string }>({ items: [], docId: '' });

/** Read the list from the editor on screen. A view that is not the one on screen is ignored. */
export function refreshReview(view?: unknown): void {
  const ed = activeEditor();
  if (view !== undefined && ed?.view !== view) return;
  if (!ed) {
    if (review.items.length) review.items = [];
    return;
  }
  const next = diagnosticList(ed.view.state);
  const same = next.length === review.items.length && next.every((d, i) => {
    const o = review.items[i]!;
    return o.id === d.id && o.from === d.from && o.to === d.to && o.line === d.line;
  });
  review.docId = ed.docId;
  if (!same) review.items = next;
}

let started = false;
/** Called once by whatever shows the list (idempotent). */
export function startReview(): void {
  if (started) return;
  started = true;
  setPublishHook((view) => refreshReview(view));
  subscribeActive(() => refreshReview());
  refreshReview();
}

/** The status bar's words: how many, or that suggestions are off. */
export const suggestionCount = (): number => review.items.length;
export const suggestionsOff = (): boolean => settings.suggestions.intensity === 'off';

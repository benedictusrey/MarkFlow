// Folder search: the query, its two switches and what the last search found. Kept here so the results stay
// when the sidebar shows another panel.
import { t } from '../i18n/t';
import { asWsError, workspaceSearch, type SearchMatch } from '../ipc/workspace';
import { folderChanged, workspace } from './workspace.svelte';

export const search = $state({
  query: '',
  regex: false,
  matchCase: false,
  running: false,
  matches: [] as SearchMatch[],
  truncated: false,
  /** A search has finished for the current query. */
  done: false,
  error: null as string | null,
});

let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Search the folder now. A newer search replaces the one running (the backend stops it). */
export async function runSearch(): Promise<void> {
  clearTimeout(timer);
  const id = ++seq;
  if (!workspace.root || search.query === '') {
    search.matches = [];
    search.truncated = false;
    search.done = false;
    search.running = false;
    search.error = null;
    return;
  }
  search.running = true;
  search.error = null;
  try {
    const out = await workspaceSearch(search.query, { regex: search.regex, matchCase: search.matchCase });
    if (id !== seq || out.cancelled) return;
    search.matches = out.matches;
    search.truncated = out.truncated;
    search.done = true;
  } catch (e) {
    if (id !== seq) return;
    const err = asWsError(e);
    search.matches = [];
    search.truncated = false;
    search.done = false;
    search.error = err.kind === 'BadPattern' ? t('search.badPattern', { reason: err.message }) : t('search.failed');
  } finally {
    if (id === seq) search.running = false;
  }
}

/** Search after a short pause in typing. */
export function searchSoon(ms = 250): void {
  clearTimeout(timer);
  timer = setTimeout(() => void runSearch(), ms);
}

export function resetSearch(): void {
  seq++;
  clearTimeout(timer);
  search.matches = [];
  search.truncated = false;
  search.done = false;
  search.running = false;
  search.error = null;
}

// A different folder (or none) means the old query and its results no longer mean anything.
folderChanged.push(() => {
  search.query = '';
  resetSearch();
});

// Where diagnostics come from. A source registers itself and is asked, after the typing pause, about the blocks
// that changed. The built-in hygiene source is one; spelling and style (Task 18) are others.
//
// A source marks a fix safe (Fix.safe) only when it is lossless: the document means and renders the same after it (trailing
// whitespace that is not a hard break, say). Fix-all, in the menu and as a command, applies safe fixes and nothing
// else, so a rewrite of the author's words (a spelling or style change) is never safe.
import type { DiagnosticSource } from './types';

const sources = new Map<string, DiagnosticSource>();
/** Told that what sources say may be different now; `docIds` names the documents concerned (all of them when absent). */
type Listener = (docIds?: ReadonlySet<string>) => void;
const listeners = new Set<Listener>();

/** Add a source; the returned function removes it. A second source with the same id is refused. */
export function registerDiagnosticSource(source: DiagnosticSource): () => void {
  if (sources.has(source.id)) throw new Error(`Diagnostic source already registered: ${source.id}`);
  sources.set(source.id, source);
  listeners.forEach((cb) => cb());
  return () => {
    if (sources.get(source.id) === source) {
      sources.delete(source.id);
      listeners.forEach((cb) => cb());
    }
  };
}

export const diagnosticSources = (): DiagnosticSource[] => [...sources.values()];

/** Called when a source comes or goes (editors look at their documents again). */
export function subscribeSources(cb: Listener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Tell the editors that what a source says may be different now (a word was added to the dictionary): they look again. */
export function notifySourcesChanged(docIds?: ReadonlySet<string>): void {
  listeners.forEach((cb) => cb(docIds));
}

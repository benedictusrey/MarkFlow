// What a completion source is given: the state it reads, where the document lives, and whether the query was
// overtaken (a newer one started). Kept apart so the sources do not know about the editor view.
import type { CompletionResult } from '@codemirror/autocomplete';
import type { EditorState } from '@codemirror/state';

export interface SourceEnv {
  state: EditorState;
  /** The file of the document; null for one that was never saved. */
  docPath: string | null;
  /** A folder is open in the Explorer. */
  folderOpen: boolean;
  aborted: () => boolean;
}

export type Result = CompletionResult | null;

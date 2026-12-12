// The shapes the suggestion pipeline shares: what a source reports, and what a fix changes.
import type { EditorState, Text } from '@codemirror/state';

/** The kinds that show as underlines and fill the Review pane. */
export type DiagKind = 'spelling' | 'style' | 'hygiene';
/** Every kind of suggestion the settings can switch (A7). */
export type SuggestionKind = DiagKind | 'completions' | 'ai';
export const DIAG_KINDS: readonly DiagKind[] = ['spelling', 'style', 'hygiene'];
export const SUGGESTION_KINDS: readonly SuggestionKind[] = ['spelling', 'style', 'hygiene', 'completions', 'ai'];

export interface TextRange {
  from: number;
  to: number;
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/** One way to put a diagnostic right. All positions are in the document the diagnostic was made for. */
export interface Fix {
  label: string;
  /** True only when applying it can never change what the document means or renders. Fix-all applies safe fixes only. */
  safe: boolean;
  changes: TextChange[];
}

export interface Diagnostic {
  from: number;
  to: number;
  kind: DiagKind;
  /** Stable id of the rule, e.g. `hygiene.trailing-spaces`; ignores and the settings refer to it. */
  rule: string;
  message: string;
  fixes: Fix[];
}

/** What a source may know about where it is asked: the editor state (its syntax tree), the document and what is on screen. */
export interface SourceContext {
  state: EditorState;
  docId: string;
  /** What is on screen (the viewport); spelling and style look only at changed blocks inside it. */
  visible: TextRange;
}

/**
 * Something that looks at a document and reports diagnostics. `changed` are the blocks to look at (whole
 * paragraphs, widened by the engine from what changed); a source may report only inside them. It runs after the
 * typing pause, never on a keystroke.
 */
export interface DiagnosticSource {
  id: string;
  kind: DiagKind;
  run(doc: Text, changed: TextRange[], ctx?: SourceContext): Promise<Diagnostic[]> | Diagnostic[];
}

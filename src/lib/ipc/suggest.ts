// Typed wrappers for the checks that run in Rust: the blocks of a document go out, diagnostics come back.
import { invoke } from '@tauri-apps/api/core';

export interface NativeChange {
  from: number;
  to: number;
  insert: string;
}
export interface NativeFix {
  /** The key of the label in the strings, with `params`. */
  key: string;
  params: Record<string, string>;
  safe: boolean;
  changes: NativeChange[];
}
/** A finding, in UTF-16 units from the start of its block. The editor words the message from `rule` and `params`. */
export interface NativeDiag {
  from: number;
  to: number;
  kind: 'spelling' | 'style' | 'hygiene';
  rule: string;
  params: Record<string, string>;
  fixes: NativeFix[];
}
export interface NativeBlockDiags {
  id: number;
  diags: NativeDiag[];
}
export interface BlockOut {
  id: number;
  kind: string;
  text: string;
}
export interface OutlineOut {
  block: number;
  level: number;
  slug: string;
  text: string;
}
export interface CheckRequest {
  docId: string;
  blocks: BlockOut[];
  level: 'off' | 'quiet' | 'helpful';
  outline: OutlineOut[];
  /** The anchors of the document besides its headings (HTML ids and names, footnote targets). */
  anchors: string[];
  /** False when the outline could not be read to the end: Rust then skips what needs it. */
  outlineComplete: boolean;
  docPath: string | null;
  language: string;
  families: { lint: boolean; spelling: boolean; style: boolean };
}

/** The spell checker an answer was made with: its generation, and whether it was there. */
export interface SpellState {
  generation: number;
  available: boolean;
}
export interface CheckResponse {
  blocks: NativeBlockDiags[];
  spell: SpellState;
}

export const suggestCheck = (req: CheckRequest) => invoke<CheckResponse | null>('suggest_check', { ...req });

export interface SpellLanguage {
  tag: string;
  name: string;
}
export interface SpellLanguages {
  languages: SpellLanguage[];
  /** The language the setting stands for. */
  current: string;
  available: boolean;
}
/** The languages the system can check, and the one `setting` (a tag or `auto`) resolves to. */
export const spellLanguages = (setting: string) => invoke<SpellLanguages>('suggest_spell_languages', { setting });
/** Add a word to MarkFlow's own list (never the system's). */
export const spellAdd = (word: string) => invoke<void>('suggest_spell_add', { word });
/** How many blocks the cache answered and how many were checked. */
export const cacheStats = () => invoke<{ hits: number; misses: number }>('suggest_cache_stats');

// Context-triggered completions (A7, the Completions row): a small popover under the caret that opens only after
// a syntax trigger (`](`, `![`, `[` and text, a fence, `:` and two letters, a front matter key), never on plain
// prose. It is the suggestion policy's floating surface: while it is open nothing else floats and Tab accepts;
// it waits for the typing pause, never shows during IME composition, and follows the Completions switch.
import { acceptCompletion, autocompletion, closeCompletion, completionStatus, currentCompletions, moveCompletionSelection, startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, keymap, type PluginValue, type ViewUpdate } from '@codemirror/view';
import { t } from '../../i18n/t';
import { workspace } from '../../state/workspace.svelte';
import { docPath, onSuggestionSettings, suggestionEnabled } from '../../suggest/engine.svelte';
import { QUIET_MS } from '../../suggest/policy';
import { hideSurface, showSurface, type Surface } from '../../suggest/surfaces';
import { completionAllowed } from '../diagnostics';
import type { Result, SourceEnv } from './env';
import { keyResult } from './frontmatter';
import { imageAltResult } from './images';
import { languageResult } from './languages';
import { anchorResult, linkTextResult, pathResult } from './links';
import { emojiResult } from './emoji';
import { triggerAt, type Trigger } from './trigger';

/** Rows the popover shows at once, and how tall one is. */
export const VISIBLE_ROWS = 7;
const ROW_PX = 28;

// ---- The sources ----------------------------------------------------------------------------------------------

async function resolve(tr: Trigger, env: SourceEnv): Promise<Result> {
  switch (tr.kind) {
    case 'language':
      return languageResult(tr, env.aborted);
    case 'emoji':
      return emojiResult(tr, env.aborted);
    case 'key':
      return keyResult(tr, env);
    case 'path':
      return pathResult(tr, env);
    case 'anchor':
      return anchorResult(tr, env);
    case 'linkText':
      return linkTextResult(tr, env);
    case 'imageAlt':
      return imageAltResult(tr, env);
  }
}

/** A row that says there is nothing, for a request that was made by hand (Ctrl+Space) and found nothing. */
function noMatches(from: number): CompletionResult {
  const none: Completion = { label: t('completions.none'), type: 'none', apply: (view) => closeCompletion(view) };
  return { from, options: [none], filter: false, validFor: () => false };
}

function makeSource(docId: string) {
  return async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const view = ctx.view ?? null;
    // Nothing during composition: the editor's own word on it, not only the events.
    if (view?.composing) return null;
    const tr = triggerAt(ctx.state, ctx.pos, ctx.explicit);
    if (!tr) return null;
    // The policy has the last word (kind switched off, composition, a drag, another surface, the typing pause).
    if (view && !completionAllowed(view, ctx.explicit)) return null;
    const env: SourceEnv = { state: ctx.state, docPath: docPath(docId), folderOpen: workspace.root !== null, aborted: () => ctx.aborted };
    let result: Result;
    try {
      result = await resolve(tr, env);
    } catch {
      return null;
    }
    if (ctx.aborted || view?.composing) return null;
    if (ctx.explicit) {
      const typed = ctx.state.sliceDoc(tr.from, ctx.pos).toLowerCase();
      if (!result || !result.options.some((o) => o.label.toLowerCase().startsWith(typed))) return noMatches(tr.from);
    }
    return result && result.options.length > 0 ? result : null;
  };
}

// ---- The surface ----------------------------------------------------------------------------------------------

const isOpen = (state: EditorState): boolean => completionStatus(state) === 'active' && currentCompletions(state).length > 0;

/** Tells the policy's surfaces when the popover is up. */
class Bridge implements PluginValue {
  private surface: Surface | null = null;
  constructor(private readonly view: EditorView) {}
  update(u: ViewUpdate): void {
    const open = isOpen(u.state);
    if (open && !this.surface) {
      const view = this.view;
      this.surface = { kind: 'completion', accept: () => acceptCompletion(view), dismiss: () => closeCompletion(view) };
      showSurface(this.surface);
    } else if (!open && this.surface) this.hide();
  }
  private hide(): void {
    if (this.surface) hideSurface(this.surface);
    this.surface = null;
  }
  destroy(): void {
    this.hide();
  }
}

// ---- Look -----------------------------------------------------------------------------------------------------

const popoverTheme = EditorView.theme({
  '.cm-tooltip.cm-tooltip-autocomplete': {
    padding: 'var(--space-2)',
    background: 'var(--bg-elevated)',
    border: '1px solid var(--border-subtle)',
    borderRadius: 'var(--radius-menu)',
    boxShadow: 'var(--shadow-popover)',
    color: 'var(--text-primary)',
    fontFamily: 'var(--font-ui)',
    fontSize: 'var(--text-base)',
    transformOrigin: 'left top',
    animation: 'mf-popover-in var(--motion-base) var(--ease-enter)',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    minInlineSize: '200px',
    maxInlineSize: '420px',
    maxBlockSize: `${VISIBLE_ROWS * ROW_PX}px`,
    fontFamily: 'inherit',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--space-5)',
    blockSize: `${ROW_PX}px`,
    padding: '0 var(--space-4)',
    borderRadius: 'var(--radius-control)',
    lineHeight: 'var(--leading-ui)',
    color: 'var(--text-primary)',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    background: 'color-mix(in srgb, var(--accent) 22%, transparent)',
    color: 'var(--text-primary)',
  },
  '.cm-tooltip-autocomplete .cm-completionLabel': { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  '.cm-tooltip-autocomplete .cm-completionMatchedText': { textDecoration: 'none', fontWeight: '650' },
  '.cm-tooltip-autocomplete .cm-completionDetail': {
    margin: '0 0 0 auto',
    color: 'var(--text-muted)',
    fontSize: 'var(--text-sm)',
    fontStyle: 'normal',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  '.cm-tooltip-autocomplete > ul > li.mf-completion-none': { color: 'var(--text-muted)' },
  // Only transform and opacity move, for the length of a menu (0 under reduced motion, by the token).
  '@keyframes mf-popover-in': { from: { opacity: '0', transform: 'scale(0.98)' }, to: { opacity: '1', transform: 'none' } },
});

// ---- The extension --------------------------------------------------------------------------------------------

/**
 * The popover's own keys. CodeMirror's default map is off: it takes Ctrl+Space, which is Clear formatting (A6).
 * Asking for the list by hand is Ctrl+Shift+Space; Tab goes through the policy's surface keymap.
 */
export const completionKeys = [
  { key: 'Mod-Shift-Space', run: startCompletion },
  { key: 'ArrowDown', run: moveCompletionSelection(true) },
  { key: 'ArrowUp', run: moveCompletionSelection(false) },
  { key: 'PageDown', run: moveCompletionSelection(true, 'page') },
  { key: 'PageUp', run: moveCompletionSelection(false, 'page') },
  { key: 'Enter', run: acceptCompletion },
  { key: 'Escape', run: closeCompletion },
];

function core(docId: string): Extension {
  return [
    Prec.highest(keymap.of(completionKeys)),
    autocompletion({
      override: [makeSource(docId)],
      defaultKeymap: false,
      activateOnTyping: true,
      // The policy's pause (rule 2): a completion is looked for once typing has paused, not on every key.
      activateOnTypingDelay: QUIET_MS + 20,
      filterStrict: true,
      icons: false,
      selectOnOpen: true,
      closeOnBlur: true,
      optionClass: (c) => `mf-completion-${c.type ?? 'item'}`,
    }),
    EditorState.phrases.of({ Completions: t('completions.label') }),
    popoverTheme,
    ViewPlugin.fromClass(Bridge),
  ];
}

/** Keeps the extension in step with the Completions switch (and the intensity) without rebuilding the editor. */
class Follow implements PluginValue {
  private destroyed = false;
  private readonly off: () => void;
  constructor(
    private readonly view: EditorView,
    private readonly slot: Compartment,
    private readonly on: Extension,
  ) {
    this.off = onSuggestionSettings(() => this.sync());
    // A state kept from before a setting changed catches up as soon as it is shown (not inside this update).
    queueMicrotask(() => this.sync());
  }
  private sync(): void {
    if (this.destroyed) return;
    const want = suggestionEnabled('completions');
    if (want === (this.slot.get(this.view.state) === this.on)) return;
    this.view.dispatch({ effects: this.slot.reconfigure(want ? this.on : []) });
  }
  destroy(): void {
    this.destroyed = true;
    this.off();
  }
}

/** Ask for the list by hand (the "Show completions" command): explicit, so it does not wait for the pause. */
export function requestCompletions(view: EditorView): boolean {
  return startCompletion(view);
}

export interface CompletionsOptions {
  /** The document the state belongs to (where it lives on disk tells the path completions where to look). */
  docId: string;
  /** Large-file mode: no suggestions. */
  largeFile?: boolean;
}

export function completions(opts: CompletionsOptions): Extension {
  if (opts.largeFile) return [];
  const slot = new Compartment();
  const on = core(opts.docId);
  return [slot.of(suggestionEnabled('completions') ? on : []), ViewPlugin.define((view) => new Follow(view, slot, on))];
}

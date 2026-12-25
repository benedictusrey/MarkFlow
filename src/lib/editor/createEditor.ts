// The one CodeMirror view for the app. Each document keeps its own EditorState (so undo history is per
// document); switching tabs swaps the state in. The editor is the source of truth while typing.
import { history, standardKeymap, undo, redo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { Annotation, Compartment, EditorState, Prec, type Extension } from '@codemirror/state';
import { drawSelection, EditorView, keymap, lineNumbers, type KeyBinding } from '@codemirror/view';
import { suggestKeymap } from '../suggest/surfaces';
import { aiCard } from './aiCard';
import { frontMatter } from './frontMatter';
import { ghostText, type GhostEnv } from './ghostText';
import { caretGlide } from './caretGlide';
import { codeSelection, codeSelectionTheme } from './codeSelection';
import { completions } from './completions';
import { diagnostics } from './diagnostics';
import { alwaysMarks, liveStyle, refreshImages } from './liveStyle';
import { markdownKeymap, renumberOnDelete } from './mdCommands';
import { smartPaste } from './paste';
import { stylePreview } from './stylePreview';
import { focusMode, typewriter } from './viewModes';
import { editorTheme } from './theme';

export interface EditorOpts {
  /** Id of the first document; used to key its state. */
  docId?: string;
  /** Accessible name of the text area. */
  label?: string;
  /** Shown where the text goes while there is none. */
  hint?: string;
  lineNumbers?: boolean;
  wordWrap?: boolean;
  /** The lock: no edits, no editing caret. */
  readOnly?: boolean;
  /** Markdown syntax marks stay visible everywhere. */
  syntaxMarks?: boolean;
  /** Everything but the paragraph being written is dimmed. */
  focusMode?: boolean;
  /** The caret line stays in the middle of the window. */
  typewriter?: boolean;
  /** Documents longer than this (characters) get large-file mode. Default 5 MB. */
  largeFileThreshold?: number;
  /** From this many characters pushes are debounced instead of immediate. Default 1 MB. */
  debounceFrom?: number;
  /** Maps an image URL from the Markdown to one the webview can load. */
  resolveImage?: (src: string) => string | null;
  /** What ghost text asks of the rest of the app (tests give their own). */
  ghostEnv?: GhostEnv;
}

export type ChangeListener = (text: string, docId: string) => void;

export interface EditorHandle {
  readonly view: EditorView;
  /** Id of the document currently shown. */
  readonly docId: string;
  getText(): string;
  /** Replace the shown document's text from outside (reload, revert, recovery): one undo step, caret kept. */
  setText(text: string): void;
  /** Show another document, keeping each document's undo history, caret and scroll position. */
  setDocument(id: string, text: string): void;
  /** Forget a closed document's state. */
  dropDocument(id: string): void;
  /** Hand any debounced (large document) push to the listeners now. */
  flush(): void;
  /** Called after any change of the caret or the text, from the user or from outside. Returns an unsubscribe function. */
  onSelect(cb: () => void): () => void;
  /** Called after the user's own edits; never for `setText` / `setDocument`. Returns an unsubscribe function. */
  onChange(cb: ChangeListener): () => void;
  setOptions(next: Pick<EditorOpts, 'lineNumbers' | 'wordWrap' | 'readOnly' | 'syntaxMarks' | 'focusMode' | 'typewriter'>): void;
  /** Look at image lines again (the document moved folder, or the asset scope just opened). */
  refreshImages(): void;
  /** Load find and replace into the editor (once); the commands call this before opening the panel. */
  enableSearch(): Promise<void>;
  focus(): void;
  destroy(): void;
}

/** From this size the editor hands its text to the store after a pause instead of on every keystroke. */
export const DEBOUNCE_FROM = 1_000_000;
export const DEBOUNCE_MS = 150;
const LARGE_FILE = 5_000_000;

/**
 * Undo and redo only. CodeMirror's own history map also binds Mod-u and Alt-u (undo and redo of the selection),
 * which would swallow keys of the app (Alt starts the ribbon's KeyTips).
 */
const historyKeys: KeyBinding[] = [
  { key: 'Mod-z', run: undo, preventDefault: true },
  { key: 'Mod-y', mac: 'Mod-Shift-z', run: redo, preventDefault: true },
  { linux: 'Ctrl-Shift-z', run: redo, preventDefault: true },
];

/** Deliberately small: Enter, Backspace and Tab for lists and tables, then movement, deletion and history. */
/** A visible suggestion gets Tab and Esc first; with none showing they fall through to indent and the rest. */
export const editorKeys: KeyBinding[] = [...suggestKeymap, ...markdownKeymap, ...standardKeymap, ...historyKeys];

/** Marks transactions that come from the store, so they are not echoed back to it. */
const fromStore = Annotation.define<boolean>();

/** The smallest single change that turns `a` into `b` (common prefix and suffix removed). */
export function minimalChange(a: string, b: string): { from: number; to: number; insert: string } {
  const max = Math.min(a.length, b.length);
  let start = 0;
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  if (start > 0 && isHighSurrogate(a.charCodeAt(start - 1))) start--;
  let end = 0;
  while (end < max - start && a.charCodeAt(a.length - 1 - end) === b.charCodeAt(b.length - 1 - end)) end++;
  if (end > 0 && isLowSurrogate(a.charCodeAt(a.length - end))) end--;
  return { from: start, to: a.length - end, insert: b.slice(start, b.length - end) };
}
const normalise = (text: string) => text.replace(/\r\n?/g, '\n');
const isHighSurrogate = (c: number) => c >= 0xd800 && c < 0xdc00;
const isLowSurrogate = (c: number) => c >= 0xdc00 && c < 0xe000;

export function createEditor(parent: HTMLElement, doc: string, opts: EditorOpts = {}): EditorHandle {
  const options = { lineNumbers: false, wordWrap: true, readOnly: false, syntaxMarks: false, focusMode: false, typewriter: false, ...opts };
  const numbers = new Compartment();
  const wrap = new Compartment();
  const lock = new Compartment();
  const marks = new Compartment();
  const focus = new Compartment();
  const typing = new Compartment();
  // Find and replace is fetched the first time it is asked for.
  const finder = new Compartment();
  let searchExt: Extension = [];
  const locked = (): Extension => (options.readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []);
  const configs = (): Extension[] => [
    numbers.of(options.lineNumbers ? lineNumbers() : []),
    wrap.of(options.wordWrap ? EditorView.lineWrapping : []),
    lock.of(locked()),
    marks.of(alwaysMarks.of(options.syntaxMarks)),
    focus.of(options.focusMode ? focusMode() : []),
    typing.of(options.typewriter ? typewriter() : []),
    finder.of(searchExt),
  ];

  const states = new Map<string, EditorState>();
  const scrolls = new Map<string, number>();
  const configVersion = new Map<string, number>();
  const listeners = new Set<ChangeListener>();
  const selectListeners = new Set<() => void>();
  let version = 0;
  let searchOn = false;
  let currentId = opts.docId ?? '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timerId = '';

  const closing = new Set<string>();
  const forget = (id: string) => {
    states.delete(id);
    scrolls.delete(id);
    configVersion.delete(id);
  };
  // An external change that arrived while an IME composition was open; the latest one wins.
  let queued: { id: string; text: string } | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const applyQueued = () => {
    retry = undefined;
    if (queued === null) return;
    if (view.composing) {
      retry = setTimeout(applyQueued, 30);
      return;
    }
    const { id, text } = queued;
    queued = null;
    // A tab switch since then: the store already holds this text for that document, and the document's
    // cached state is re-synced from the store when it is shown again.
    if (id !== currentId) return;
    handle.setText(text);
    // Typing committed during the composition was in the store; make the store hold what the view now shows.
    emit(id, view.state.doc.toString());
  };
  const emit = (id: string, text: string) => listeners.forEach((cb) => cb(text, id));
  const flush = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    const st = timerId === currentId ? view.state : states.get(timerId);
    if (st) emit(timerId, st.doc.toString());
  };

  const common: Extension[] = [
    history(),
    // So every app shortcut reaches the app.
    keymap.of(editorKeys),
    stylePreview(),
    renumberOnDelete,
    smartPaste(),
    drawSelection(),
    caretGlide(),
    // The line being written keeps some room under it, as on a page.
    EditorView.cursorScrollMargin.of({ x: 5, y: 72 }),
    // Over everything else that marks the text, so the fill is the innermost.
    Prec.highest([codeSelection, codeSelectionTheme]),
    markdown({ base: markdownLanguage, addKeymap: false, extensions: [frontMatter] }),
    editorTheme,
    EditorView.contentAttributes.of({
      'aria-label': opts.label ?? '',
      spellcheck: 'false',
      autocorrect: 'off',
      autocapitalize: 'off',
    }),
    // An attribute drawn by the theme, so the hint is never part of the text.
    EditorView.contentAttributes.of((v): Record<string, string> => (opts.hint && v.state.doc.length === 0 ? { 'data-hint': opts.hint, 'aria-placeholder': opts.hint } : {})),
    EditorView.domEventHandlers({
      compositionend: () => {
        if (queued !== null && retry === undefined) retry = setTimeout(applyQueued, 0);
        return false;
      },
    }),
    EditorView.updateListener.of((u) => {
      if (u.selectionSet || u.docChanged) selectListeners.forEach((cb) => cb());
      if (!u.docChanged || u.transactions.every((tr) => tr.annotation(fromStore))) return;
      if (u.state.doc.length >= (opts.debounceFrom ?? DEBOUNCE_FROM)) {
        clearTimeout(timer);
        timerId = currentId;
        timer = setTimeout(flush, DEBOUNCE_MS);
      } else {
        clearTimeout(timer);
        timer = undefined;
        emit(currentId, u.state.doc.toString());
      }
    }),
  ];

  const makeState = (text: string, id: string): EditorState =>
    EditorState.create({
      doc: text,
      extensions: [
        common,
        configs(),
        liveStyle({
          largeFile: text.length > (opts.largeFileThreshold ?? LARGE_FILE),
          resolveImage: (src) => (opts.resolveImage ? opts.resolveImage(src) : src),
        }),
        diagnostics({ docId: id, largeFile: text.length > (opts.largeFileThreshold ?? LARGE_FILE) }),
        completions({ docId: id, largeFile: text.length > (opts.largeFileThreshold ?? LARGE_FILE) }),
        aiCard(),
        ghostText({ docId: id, largeFile: text.length > (opts.largeFileThreshold ?? LARGE_FILE), env: opts.ghostEnv }),
      ],
    });

  const first = makeState(doc, currentId);
  states.set(currentId, first);
  configVersion.set(currentId, version);
  const view = new EditorView({ state: first, parent });

  const external = (state: EditorState, raw: string) => {
    const old = state.doc.toString();
    const text = normalise(raw);
    if (old === text) return state;
    return state.update({ changes: minimalChange(old, text), userEvent: 'external', annotations: fromStore.of(true) }).state;
  };

  const applyOptions = () => {
    view.dispatch({
      effects: [
        numbers.reconfigure(options.lineNumbers ? lineNumbers() : []),
        wrap.reconfigure(options.wordWrap ? EditorView.lineWrapping : []),
        lock.reconfigure(locked()),
        marks.reconfigure(alwaysMarks.of(options.syntaxMarks)),
        focus.reconfigure(options.focusMode ? focusMode() : []),
        typing.reconfigure(options.typewriter ? typewriter() : []),
        finder.reconfigure(searchExt),
      ],
    });
    configVersion.set(currentId, version);
  };

  const handle: EditorHandle = {
    view,
    get docId() {
      return currentId;
    },
    getText: () => view.state.doc.toString(),
    setText(raw) {
      // The store sees what the user typed before the outside change lands.
      flush();
      if (view.composing) {
        queued = { id: currentId, text: raw };
        return;
      }
      queued = null;
      const old = view.state.doc.toString();
      const text = normalise(raw);
      if (old === text) return;
      view.dispatch({ changes: minimalChange(old, text), userEvent: 'external', annotations: fromStore.of(true) });
    },
    flush,
    setDocument(id, text) {
      if (id === currentId) return this.setText(text);
      flush();
      queued = null;
      if (closing.delete(currentId)) forget(currentId);
      else {
        states.set(currentId, view.state);
        scrolls.set(currentId, view.scrollDOM.scrollTop);
      }
      const known = states.get(id);
      const state = known ? external(known, text) : makeState(text, id);
      // A state just made already has the options in force; only one kept from before may be behind.
      if (!known) configVersion.set(id, version);
      currentId = id;
      view.setState(state);
      if (configVersion.get(id) !== version) applyOptions();
      view.scrollDOM.scrollTop = scrolls.get(id) ?? 0;
    },
    dropDocument(id) {
      flush();
      // The shown document goes as soon as another one takes its place.
      if (id === currentId) closing.add(id);
      else forget(id);
    },
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    onSelect(cb) {
      selectListeners.add(cb);
      return () => selectListeners.delete(cb);
    },
    setOptions(next) {
      let changed = false;
      for (const k of ['lineNumbers', 'wordWrap', 'readOnly', 'syntaxMarks', 'focusMode', 'typewriter'] as const) {
        if (next[k] !== undefined && next[k] !== options[k]) {
          options[k] = next[k];
          changed = true;
        }
      }
      if (!changed) return;
      version++;
      applyOptions();
    },
    async enableSearch() {
      if (searchOn) return;
      searchOn = true;
      searchExt = (await import('./search')).searchExtension();
      version++;
      applyOptions();
    },
    refreshImages: () => view.dispatch({ effects: refreshImages }),
    focus: () => view.focus(),
    destroy() {
      flush();
      clearTimeout(retry);
      listeners.clear();
      selectListeners.clear();
      view.destroy();
    },
  };
  return handle;
}

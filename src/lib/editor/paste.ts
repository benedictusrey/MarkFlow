// Smart paste and drop: a URL over a selection becomes a link, clipboard HTML becomes Markdown, and image
// data is saved beside the document and linked.
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { t } from '../i18n/t';
import { asDocError, clipboardImageSave, htmlToMarkdown, imageImport, imageSave } from '../ipc/api';
import { documents } from '../state/documents.svelte';
import { URL_RE } from './mdCommands';

/** The part of a clipboard (or drag) data object the paste logic reads. */
export interface ClipboardLike {
  getData(type: string): string;
  files: ArrayLike<File>;
}

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const IMAGE_PATH = /\.(png|jpe?g|gif|webp)$/i;
export const isImagePath = (path: string): boolean => IMAGE_PATH.test(path);

// Markup worth converting. A page of plain `<div>` and `<span>` (copied from a code editor, say) is not.
// Larger HTML is pasted as its plain text, without a trip to the backend.
const MAX_HTML = 2_000_000;
const STRUCTURE = /<(?:b|strong|i|em|a|ul|ol|li|h[1-6]|table|img|pre|code|blockquote|del|s|strike|u|hr|p)[\s>/]/i;

function insertText(view: EditorView, text: string): void {
  view.dispatch(view.state.replaceSelection(text), { userEvent: 'input.paste', scrollIntoView: true });
}

/** Insert `text` over the selection as it is: no link or HTML handling. Used by "Paste as plain text". */
export function insertPlainText(view: EditorView, text: string): void {
  if (view.state.readOnly || !text) return;
  insertText(view, text.replace(/\r\n?/g, '\n'));
}

async function pasteHtml(view: EditorView, html: string, plain: string): Promise<void> {
  let md = '';
  try {
    md = (await htmlToMarkdown(html)).trim();
  } catch {
    md = '';
  }
  const text = md || plain;
  if (!text || !view.dom.isConnected || view.state.readOnly) return;
  insertText(view, text.replace(/\r\n?/g, '\n'));
}

/** `![](path)` with the caret between the brackets, at `at` or over the selection. Returns where it ends. */
function insertImageLink(view: EditorView, rel: string, at?: number): number {
  const encoded = rel.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
  const link = `![](${encoded})`;
  const sel = view.state.selection.main;
  const from = at ?? sel.from;
  const to = at === undefined ? sel.to : at;
  view.dispatch({
    changes: { from, to, insert: link },
    selection: EditorSelection.cursor(from + 2),
    userEvent: 'input.paste',
    scrollIntoView: true,
  });
  return from + link.length;
}

/** Where images can go: the document must have a folder. Says so in the bar when it does not. */
function imageTarget(): { id: string; path: string } | null {
  const doc = documents.active;
  if (doc.path === null) {
    documents.bar = { tone: 'warning', message: t('image.saveFirst'), docId: doc.id };
    return null;
  }
  return { id: doc.id, path: doc.path };
}

function imageFailed(e: unknown): void {
  const err = asDocError(e);
  const key = `reason.${err.kind}`;
  const reason = t(key);
  documents.bar = { tone: 'error', message: t('image.failed', { reason: reason === key ? t('reason.Io') : reason }) };
}

async function addImage(view: EditorView, save: (docPath: string) => Promise<string>, at?: number): Promise<number | undefined> {
  const target = imageTarget();
  if (!target) return at;
  try {
    const rel = await save(target.path);
    if (!view.dom.isConnected || documents.active.id !== target.id) return at;
    return insertImageLink(view, rel, at === undefined ? undefined : Math.min(at, view.state.doc.length));
  } catch (e) {
    imageFailed(e);
    return at;
  }
}

/** Save image data (a pasted or dropped image) beside the document and link it. */
export async function insertImageBytes(view: EditorView, bytes: Uint8Array, at?: number): Promise<void> {
  if (!imageTarget()) return;
  await addImage(view, (docPath) => imageSave(docPath, bytes), at);
}

/** Copy dropped image files beside the document and link them, one per line, at `at` or the caret. */
export async function insertImageFiles(view: EditorView, paths: string[], at?: number): Promise<void> {
  if (!imageTarget()) return;
  let where = at;
  for (const source of paths) where = await addImage(view, (docPath) => imageImport(docPath, source), where);
}

/** Insert Paste image: the picture on the clipboard is saved beside the document and linked. */
export async function pasteClipboardImage(view: EditorView): Promise<void> {
  const target = imageTarget();
  if (!target) return;
  try {
    const rel = await clipboardImageSave(target.path);
    if (rel === null) {
      documents.bar = { tone: 'info', message: t('image.noClipboard') };
      return;
    }
    if (view.dom.isConnected && documents.active.id === target.id) insertImageLink(view, rel);
  } catch (e) {
    imageFailed(e);
  }
}

async function insertImageBlob(view: EditorView, file: File, at?: number): Promise<void> {
  if (!imageTarget()) return;
  await insertImageBytes(view, new Uint8Array(await file.arrayBuffer()), at);
}

// Ctrl+Shift+V: the key press is let through as a normal paste, and the paste that follows is plain text.
// WebView2 raises the paste event twice for that chord, so a second one right after the first is dropped.
const PLAIN_WINDOW_MS = 1000;
const REPEAT_MS = 150;
let plainRequestedAt = -Infinity;
let plainPastedAt = -Infinity;

/** Note that the paste that follows (within a second) should insert plain text only. */
export function requestPlainPaste(): void {
  plainRequestedAt = Date.now();
  plainPastedAt = -Infinity;
}

/** A plain Ctrl+V: no plain-text request is pending any more. */
export function cancelPlainPaste(): void {
  plainRequestedAt = -Infinity;
  plainPastedAt = -Infinity;
}

/** The paste logic, apart from the DOM event so it can be tested. True when the event was handled. */
export function handlePaste(view: EditorView, event: Event, clip: ClipboardLike): boolean {
  if (view.state.readOnly) return false;
  const plain = clip.getData('text/plain');
  const html = clip.getData('text/html');
  const now = Date.now();
  if (now - plainRequestedAt < PLAIN_WINDOW_MS) {
    event.preventDefault();
    if (now - plainPastedAt > REPEAT_MS) insertPlainText(view, plain);
    plainPastedAt = now;
    return true;
  }
  const image = Array.from(clip.files).find((f) => IMAGE_TYPES.has(f.type));
  if (image && !plain.trim()) {
    event.preventDefault();
    void insertImageBlob(view, image);
    return true;
  }
  const sel = view.state.selection.main;
  const url = plain.trim();
  if (view.state.selection.ranges.length === 1 && !sel.empty && URL_RE.test(url)) {
    const label = view.state.sliceDoc(sel.from, sel.to);
    if (!label.includes('\n')) {
      event.preventDefault();
      const link = `[${label}](${url})`;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: link },
        selection: EditorSelection.cursor(sel.from + link.length),
        userEvent: 'input.paste',
        scrollIntoView: true,
      });
      return true;
    }
  }
  if (html.trim() && html.length <= MAX_HTML && STRUCTURE.test(html)) {
    event.preventDefault();
    void pasteHtml(view, html, plain);
    return true;
  }
  return false;
}

/** The editor extension: paste handling, and image files dropped as DOM events. */
export const smartPaste = () =>
  EditorView.domEventHandlers({
    keydown(event) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'v') {
          if (event.shiftKey) requestPlainPaste();
          else cancelPlainPaste();
          // The paste, cut and copy shortcuts belong to the browser's own events here; the app-level commands
          // behind the ribbon buttons must not run over them.
          event.stopPropagation();
        } else if ((key === 'x' || key === 'c') && !event.shiftKey) event.stopPropagation();
      }
      return false;
    },
    paste(event, view) {
      return event.clipboardData ? handlePaste(view, event, event.clipboardData) : false;
    },
    drop(event, view) {
      if (view.state.readOnly) return false;
      const images = Array.from(event.dataTransfer?.files ?? []).filter((f) => IMAGE_TYPES.has(f.type));
      if (images.length === 0) return false;
      event.preventDefault();
      const at = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? undefined;
      for (const file of images) void insertImageBlob(view, file, at);
      return true;
    },
  });

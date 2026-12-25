// Open documents, tabs and the open/save/close flows.
import { t } from '../i18n/t';
import {
  asDocError,
  diffLines,
  dialogOpen,
  dialogSave,
  docOpen,
  docReopen,
  docSave,
  docxOpen,
  recentAdd,
  recoveryClear,
  recoveryList,
  type DiffLine,
  type DocErrorInfo,
  type Eol,
  type LoadedDoc,
  type Session,
  type SnapshotDoc,
} from '../ipc/api';
import { headingOf, headingTitle, safeFileName } from './titles';

export interface Doc {
  id: string;
  path: string | null;
  name: string;
  text: string;
  savedText: string;
  encoding: string;
  bom: boolean;
  eol: Eol;
  mixedEol: boolean;
  lossy: boolean;
  mtime: number;
  /** The file was deleted or moved by another program: the tab stays open and counts as unsaved. */
  missing: boolean;
  /** The "Untitled N" name an untitled document falls back to when its text has no heading. */
  untitledName: string;
  /** Encoding, byte order mark and line ending the file on disk has: a document that differs counts as edited. */
  savedEncoding: string;
  savedBom: boolean;
  savedEol: Eol;
  /** A save is being written right now. */
  saving: boolean;
  /** Why the last save failed, until a save works. */
  saveFailure: string | null;
  /** The user picked the encoding to save with: Save as keeps it even for a file that could not be read exactly. */
  encodingChosen: boolean;
  /** Opened through a link of another document's preview: read only, so Save goes to Save as (R138). */
  linkOnly: boolean;
  /** The last save failed because the text holds characters the encoding cannot store: Save as writes UTF-8 (F2). */
  unencodable: boolean;
  /** Kept at the start of the tabs, and by Close others. */
  pinned: boolean;
}

export type SaveStatus = 'saved' | 'edited' | 'saving' | 'failed';

export type PromptAnswer = 'save' | 'discard' | 'cancel';
/** `close`: Save / Don't save / Cancel. `revert`: Revert (answered `discard`) / Cancel. */
export interface Prompt {
  kind: 'close' | 'revert';
  docId: string;
}
export interface QuitPrompt {
  docs: Array<{ id: string; name: string }>;
}
export interface Bar {
  tone: 'info' | 'warning' | 'error';
  message: string;
  /** When set, the bar offers "Save as…" for this document. */
  docId?: string;
  /** When set, the document changed on disk while it had unsaved edits: the bar offers the three ways out. */
  conflictDocId?: string;
  /** When set, the document holds characters its encoding cannot store: the bar offers to save it as UTF-8 (F2). */
  encodingDocId?: string;
  /** An extra button that runs a command (it is dimmed while the command cannot run). */
  action?: { label: string; command: string };
}
/** The Compare dialog: my text against what is on disk. */
export interface CompareState {
  docId: string;
  name: string;
  lines: DiffLine[];
  /** Only shown: there is nothing to choose between. */
  readOnly?: boolean;
}

/** Above this many characters a document is large: suggestions, completions and image previews are off (A10). */
export const LARGE_FILE_CHARS = 5_000_000;

/** How long a "Reloaded from disk" note stays up. */
const INFO_BAR_MS = 4000;

const isWord = (path: string) => /\.docx$/i.test(path);

export function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function dirname(path: string): string | null {
  const i = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return i > 0 ? path.slice(0, i) : null;
}

/** Windows paths are case-insensitive and accept both separators. */
const samePath = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

/** The part of `path` below `folder` (with its leading separator), '' when it is the folder itself, null when it lies elsewhere. */
function below(path: string, folder: string): string | null {
  const p = path.replace(/\\/g, '/');
  const f = folder.replace(/\\/g, '/').replace(/\/+$/, '');
  if (p.toLowerCase() === f.toLowerCase()) return '';
  return p.toLowerCase().startsWith(f.toLowerCase() + '/') ? path.slice(f.length) : null;
}


/** Why a write failed, in the catalogue's words (`reason.<kind>`); "something went wrong" for a kind it lacks. */
export function writeReason(err: DocErrorInfo): string {
  const key = `reason.${err.kind}`;
  const s = t(key, { backup: err.backup ?? '' });
  return s === key ? t('reason.Io') : s;
}

class Documents {
  list: Doc[] = $state([]);
  activeId = $state('');
  prompt: Prompt | null = $state(null);
  quit: QuitPrompt | null = $state(null);
  bar: Bar | null = $state(null);
  compare: CompareState | null = $state(null);
  /** The last session is still being read although the start went on: it is not written over, and takes no focus. */
  restoring = $state(false);
  /** Files closed in this run, the last one last. */
  closed: string[] = $state([]);
  /** Set once a quit has completed: nothing more is snapshotted for the next launch. */
  exiting = false;
  /** The last session could not be checked: the saved snapshot is left alone until the user edits. */
  recoveryFailed = false;
  /** Folder chosen with Open folder; the sidebar reads it in a later task. */
  folder: string | null = $state(null);

  /** Called when a quit begins, while every document is still open. */
  beforeQuit: (() => void) | null = null;
  /** Called when a file was opened from the disk as a new tab. */
  afterOpen: (() => void) | null = null;
  /** Set by the editor: hands over typing it has not pushed yet (large documents are debounced). */
  beforeRead: (() => void) | null = null;
  /** Set by the editor: brings generated content (the table of contents) up to date before a document is written. */
  beforeSave: ((id: string) => Promise<void>) | null = null;
  /** Called after a document was written to its own file (Save, Save as): the shell reloads settings.json from here. */
  /** Called after any document was written (the checks that look at the disk look again). */
  readonly savedListeners = new Set<(path: string | null) => void>();
  afterSave: ((doc: Doc) => void) | null = null;
  /** Called when Save as gave a document a new path (things kept per file move with it). */
  afterSaveAs: ((doc: Doc) => void) | null = null;
  /** Asked before a document is written to `path`: a sentence says why the write is refused, null lets it go ahead. */
  validateWrite: ((path: string, text: string) => string | null) | null = null;
  #seq = 0;
  #redirtied = false;
  #quitting: Promise<boolean> | null = null;
  /** What each document's file held when it changed under unsaved edits. */
  #conflicts = new Map<string, LoadedDoc>();
  #promptDone: ((a: PromptAnswer) => void) | null = null;
  #quitDone: ((a: PromptAnswer, ids: string[]) => void) | null = null;

  constructor() {
    this.reset();
  }

  /** Back to a single fresh Untitled document. */
  reset(): void {
    this.#promptDone?.('cancel');
    this.#quitDone?.('cancel', []);
    this.#promptDone = null;
    this.#quitDone = null;
    this.list = [];
    this.prompt = null;
    this.quit = null;
    this.bar = null;
    this.compare = null;
    this.closed = [];
    this.exiting = false;
    this.recoveryFailed = false;
    this.#conflicts.clear();
    this.folder = null;
    this.newUntitled();
  }

  get active(): Doc {
    return this.list.find((d) => d.id === this.activeId) ?? this.list[0]!;
  }

  #dirty(d: Doc): boolean {
    return d.missing || d.text !== d.savedText || d.encoding !== d.savedEncoding || d.bom !== d.savedBom || d.eol !== d.savedEol;
  }

  /** What the status bar says about this document's file. */
  saveStatus(id: string): SaveStatus {
    const d = this.list.find((x) => x.id === id);
    if (!d) return 'saved';
    if (d.saving) return 'saving';
    if (d.saveFailure !== null) return 'failed';
    return this.#dirty(d) ? 'edited' : 'saved';
  }

  /** Bring the last save failure back up as a bar. */
  showSaveFailure(id: string): void {
    const d = this.list.find((x) => x.id === id);
    if (d?.saveFailure) this.bar = d.unencodable ? { tone: 'error', message: d.saveFailure, encodingDocId: d.id } : { tone: 'error', message: d.saveFailure, docId: d.id };
  }

  /** The line ending the next save writes. The text in memory always uses `\n`. */
  setEol(id: string, eol: Eol): void {
    const d = this.list.find((x) => x.id === id);
    if (!d) return;
    d.eol = eol;
    // Saving now writes one kind everywhere, as chosen: the file's mix is no longer news.
    d.mixedEol = false;
  }

  /** The encoding (and byte order mark) the next save writes. */
  setEncoding(id: string, encoding: string, bom: boolean): void {
    const d = this.list.find((x) => x.id === id);
    if (!d) return;
    d.encoding = encoding;
    d.bom = bom;
    d.encodingChosen = true;
  }

  /** Read the file again as `encoding`. Needs a saved file and no unsaved changes, so nothing is lost. */
  async reopenWithEncoding(id: string, encoding: string): Promise<boolean> {
    this.beforeRead?.();
    const doc = this.list.find((d) => d.id === id);
    if (!doc || doc.path === null) return false;
    if (this.#dirty(doc)) {
      this.bar = { tone: 'info', message: t('bar.reopenDirty', { name: doc.name }) };
      return false;
    }
    const before = doc.text;
    try {
      const loaded = await docReopen(doc.path, encoding);
      this.beforeRead?.();
      // Typed (or changed any other way) while the file was being read: that work wins.
      if (doc.text !== before || this.#dirty(doc)) {
        this.bar = { tone: 'info', message: t('bar.reopenRaced', { name: doc.name }) };
        return false;
      }
      this.#apply(doc, loaded);
      this.#conflicts.delete(id);
      return true;
    } catch (e) {
      this.bar = { tone: 'error', message: t('bar.openFailed', { name: doc.name, reason: this.#openReason(asDocError(e)) }) };
      return false;
    }
  }

  isDirty(id: string): boolean {
    const d = this.list.find((x) => x.id === id);
    return !!d && this.#dirty(d);
  }

  get dirtyDocs(): Doc[] {
    return this.list.filter((d) => this.#dirty(d));
  }

  setText(id: string, text: string): void {
    const d = this.list.find((x) => x.id === id);
    if (!d) return;
    d.text = text;
    this.recoveryFailed = false;
    // An untitled document is named after its first heading.
    if (d.path === null) d.name = headingTitle(text) ?? d.untitledName;
  }

  activate(id: string): void {
    if (!this.list.some((d) => d.id === id)) return;
    this.activeId = id;
    this.#showPendingConflict(id);
  }

  /** Activate the tab `delta` places from the active one, wrapping. */
  cycle(delta: number): void {
    const n = this.list.length;
    if (n < 2) return;
    const i = this.list.findIndex((d) => d.id === this.activeId);
    this.activeId = this.list[(i + delta + n) % n]!.id;
    this.#showPendingConflict(this.activeId);
  }

  /** A quit is being asked about or carried out. */
  get quitting(): boolean {
    return this.#quitting !== null || this.exiting;
  }

  hasConflict(id: string): boolean {
    return this.#conflicts.has(id);
  }

  /** Pinned tabs come first; a tab moves within its own group. */
  move(from: number, to: number): void {
    const pins = this.list.filter((d) => d.pinned).length;
    to = this.list[from]?.pinned ? Math.min(to, pins - 1) : Math.max(to, pins);
    if (from === to || from < 0 || to < 0 || from >= this.list.length || to >= this.list.length) return;
    const [d] = this.list.splice(from, 1);
    this.list.splice(to, 0, d!);
  }

  togglePin(id: string): void {
    const from = this.list.findIndex((d) => d.id === id);
    if (from === -1) return;
    const pins = this.list.filter((d) => d.pinned).length;
    const [d] = this.list.splice(from, 1);
    this.list.splice(d!.pinned ? pins - 1 : pins, 0, d!);
    this.list.find((x) => x.id === id)!.pinned = !d!.pinned;
  }

  #nextUntitledName(): string {
    const used = new Set<number>();
    for (const d of this.list) {
      if (d.path !== null) continue;
      const m = /^Untitled(?: (\d+))?$/.exec(d.untitledName);
      if (m) used.add(m[1] ? Number(m[1]) : 1);
    }
    let n = 1;
    while (used.has(n)) n++;
    return n === 1 ? t('doc.untitled') : t('doc.untitledN', { n });
  }

  #add(
    doc: Omit<Doc, 'id' | 'savedEncoding' | 'savedBom' | 'savedEol' | 'saving' | 'saveFailure' | 'encodingChosen' | 'linkOnly' | 'unencodable' | 'pinned'> &
      Partial<Pick<Doc, 'savedEncoding' | 'savedBom' | 'savedEol' | 'linkOnly' | 'pinned'>>,
  ): string {
    const id = `d${++this.#seq}`;
    this.list.push({
      id,
      linkOnly: false,
      savedEncoding: doc.encoding,
      savedBom: doc.bom,
      savedEol: doc.eol,
      saving: false,
      saveFailure: null,
      encodingChosen: false,
      unencodable: false,
      pinned: false,
      ...doc,
    });
    this.activeId = id;
    return id;
  }

  newUntitled(): string {
    const untitledName = this.#nextUntitledName();
    return this.#add({
      path: null,
      name: untitledName,
      untitledName,
      text: '',
      savedText: '',
      encoding: 'utf-8',
      bom: false,
      eol: 'lf',
      mixedEol: false,
      lossy: false,
      mtime: 0,
      missing: false,
    });
  }

  /** The one Untitled tab nobody has touched, which gives way to a file. */
  #starter(): string | null {
    const lone = this.list.length === 1 ? this.list[0]! : null;
    return lone && lone.path === null && lone.text === '' && lone.savedText === '' ? lone.id : null;
  }

  #addFile(l: LoadedDoc, pinned = false): string {
    const starter = this.#starter();
    const id = this.#add({
      path: l.path,
      name: basename(l.path),
      text: l.text,
      savedText: l.text,
      encoding: l.encoding,
      bom: l.bom,
      eol: l.eol,
      mixedEol: l.mixedEol,
      lossy: l.lossy,
      mtime: l.mtime,
      missing: false,
      untitledName: '',
      linkOnly: l.linkOnly === true,
      pinned,
    });
    if (starter) this.list = this.list.filter((d) => d.id !== starter);
    return id;
  }

  /** A Word document becomes a new, unsaved Markdown document; the Word file stays as it is. */
  async #importWord(path: string): Promise<string | null> {
    const file = basename(path);
    try {
      const { text, pictures } = await docxOpen(path);
      const starter = this.#starter();
      const id = this.newUntitled();
      if (starter) this.list = this.list.filter((d) => d.id !== starter);
      this.list.find((d) => d.id === id)!.untitledName = file.replace(/\.docx$/i, '');
      this.setText(id, text);
      this.bar = { tone: 'info', message: t(pictures ? 'bar.wordOpenedPictures' : 'bar.wordOpened', { name: file, count: pictures }) };
      return id;
    } catch (e) {
      this.bar = { tone: 'error', message: t('bar.openFailed', { name: file, reason: this.#openReason(asDocError(e)) }) };
      return null;
    }
  }

  /** Bring back the files of the last session in their order. What cannot be read is left out without a word. */
  async restore(s: Session): Promise<void> {
    const reads = await Promise.all(s.files.map((f) => (this.#byPath(f.path) ? null : docOpen(f.path).catch(() => null))));
    const recovered = this.#starter() ? null : this.activeId;
    reads.forEach((l, i) => {
      if (l && !this.#byPath(l.path)) this.#addFile(l, s.files[i]!.pinned);
    });
    // Recovered documents take the place and the pin they had; those without a file come last.
    const place = (d: Doc) => s.files.findIndex((f) => d.path !== null && samePath(f.path, d.path));
    for (const d of this.list) d.pinned ||= s.files[place(d)]?.pinned === true;
    const rank = (d: Doc) => (d.pinned ? 0 : 1e6) + (place(d) === -1 ? 1e5 : place(d));
    this.list = [...this.list].sort((a, b) => rank(a) - rank(b));
    const active = s.active === null ? undefined : this.#byPath(s.active);
    this.activeId = (this.restoring ? (recovered ?? active?.id) : (active?.id ?? recovered)) ?? this.list[0]!.id;
  }

  /** Open the file closed last that is not open now. */
  async reopenClosed(): Promise<string | null> {
    while (this.closed.length > 0) {
      const path = this.closed.pop()!;
      if (!this.#byPath(path)) return this.open(path);
    }
    return null;
  }

  /** Open several files: read at the same time, tabs in the order given. Returns the id of the last one opened. */
  async openMany(paths: string[]): Promise<string | null> {
    if (paths.length === 1) return this.open(paths[0]!);
    const reads = paths.map((p) => (this.#byPath(p) || isWord(p) ? undefined : docOpen(p)));
    // Each answer is looked at in its turn; one that fails early must not count as unhandled until then.
    reads.forEach((r) => r?.catch(() => {}));
    let last: string | null = null;
    for (const [i, p] of paths.entries()) last = (await this.open(p, reads[i])) ?? last;
    return last;
  }

  /** Open `path`, or ask for files when none is given. Returns the document id (the last one opened). `read` is the file being read already. */
  async open(path?: string, read?: Promise<LoadedDoc>): Promise<string | null> {
    if (path === undefined) return this.openMany(await dialogOpen('file', true));
    if (isWord(path)) return this.#importWord(path);
    const existing = this.#byPath(path);
    if (existing) {
      this.activeId = existing.id;
      return existing.id;
    }
    try {
      const l = await (read ?? docOpen(path));
      const id = this.#addFile(l);
      this.afterOpen?.();
      void this.#recent(l.path, 'file');
      // A10: say why a large document behaves differently.
      if (l.text.length > LARGE_FILE_CHARS) this.bar = { tone: 'info', message: t('bar.largeFile', { name: basename(l.path) }) };
      return id;
    } catch (e) {
      const err = asDocError(e);
      this.bar =
        err.kind === 'NotFound'
          ? { tone: 'error', message: t('bar.notFound', { path }) }
          : { tone: 'error', message: t('bar.openFailed', { name: basename(path), reason: this.#openReason(err) }) };
      return null;
    }
  }

  #openReason(err: DocErrorInfo): string {
    const key = `reason.open.${err.kind}`;
    const s = t(key);
    return s === key ? t('reason.open.Io') : s;
  }

  #saveReason(err: DocErrorInfo): string {
    return writeReason(err);
  }

  async #recent(path: string, kind: 'file' | 'folder'): Promise<void> {
    try {
      await recentAdd(path, kind);
    } catch {
      // The recent list is a convenience; never fail a save over it.
    }
  }

  async openFolder(): Promise<string | null> {
    const [dir] = await dialogOpen('folder', false);
    if (!dir) return null;
    this.folder = dir;
    void this.#recent(dir, 'folder');
    return dir;
  }

  /** A file or folder was renamed in the Explorer: every open document under it follows, keeping its text and tab. */
  renamePath(from: string, to: string): void {
    for (const d of this.list) {
      if (d.path === null) continue;
      const rest = below(d.path, from);
      if (rest === null) continue;
      d.path = to.replace(/[\\/]+$/, '') + rest;
      d.name = basename(d.path);
    }
  }

  /** A file or folder was moved to the Recycle Bin: open documents under it keep their tab and text and count as unsaved. */
  pathRemoved(path: string): void {
    let last: Doc | null = null;
    for (const d of this.list) {
      if (d.path !== null && below(d.path, path) !== null) {
        this.#markMissing(d);
        last = d;
      }
    }
    if (last) this.bar = { tone: 'warning', message: t('bar.deleted', { name: last.name }), docId: last.id };
  }

  /**
   * Write `doc` to `path`; on failure raise the error bar for `doc` and return null. With `expectedMtime` the file
   * must still have the timestamp it had when it was loaded or last saved: `'changed'` when it does not (F10).
   */
  async #write(doc: Doc, path: string, encoding: string, bom: boolean, expectedMtime: number | null = null, auto = false) {
    doc.saving = true;
    try {
      return await docSave(path, doc.text, encoding, bom, doc.eol, expectedMtime, auto);
    } catch (e) {
      const err = asDocError(e);
      if (err.kind === 'ChangedOnDisk') return 'changed' as const;
      if (err.kind === 'InvalidEncoding') {
        // F2: Save as in the same encoding would fail again; the way out is UTF-8, which stores every character.
        doc.unencodable = true;
        const message = t('bar.saveUnencodable', { name: doc.name, encoding });
        doc.saveFailure = message;
        this.bar = { tone: 'error', message, encodingDocId: doc.id };
        return null;
      }
      const message = t('bar.saveFailed', { name: doc.name, reason: this.#saveReason(err) });
      doc.saveFailure = message;
      this.bar = { tone: 'error', message, docId: doc.id };
      return null;
    } finally {
      doc.saving = false;
    }
  }

  /** The encoding Save as and Save a copy write: UTF-8 for a file that cannot be written back in its own. */
  #targetEncoding(doc: Doc): [string, boolean] {
    return (doc.lossy || doc.unencodable) && !doc.encodingChosen ? ['utf-8', false] : [doc.encoding, doc.bom];
  }

  /** F2: switch the document to UTF-8 (no byte order mark) and save it. */
  async saveAsUtf8(id: string): Promise<boolean> {
    if (!this.list.some((d) => d.id === id)) return false;
    this.setEncoding(id, 'utf-8', false);
    return this.save(id);
  }

  /**
   * F10: the file changed on disk since it was loaded, and the watcher did not say so. Same text as last saved (only
   * touched): note the new timestamp and save once more. Otherwise the conflict bar offers Keep mine / Load from
   * disk / Compare, and nothing is written.
   */
  async #changedOnDisk(doc: Doc, retry: boolean): Promise<boolean> {
    let disk: LoadedDoc;
    try {
      disk = await docOpen(doc.path!);
    } catch (e) {
      const err = asDocError(e);
      if (err.kind === 'NotFound') this.#markMissing(doc);
      else this.bar = { tone: 'error', message: t('bar.openFailed', { name: doc.name, reason: this.#openReason(err) }) };
      return false;
    }
    if (retry && disk.text === doc.savedText) {
      doc.mtime = disk.mtime;
      return this.#save(doc.id, false);
    }
    this.#conflicts.set(doc.id, disk);
    this.#showConflict(doc.id);
    return false;
  }

  /** Let the editor refresh generated content; a failure there never stops the save. */
  #prepare(id: string): Promise<void> | void {
    this.beforeRead?.();
    // Generated content is brought up to date only when the document has changed: saving a clean file never rewrites it.
    if (!this.beforeSave || !this.isDirty(id)) return;
    return this.beforeSave(id).then(
      () => this.beforeRead?.(),
      // The file is written as it is.
      () => this.beforeRead?.(),
    );
  }

  /** `auto`: AutoSave asked, so the file does not move up in the recent list and the history keeps fewer versions. */
  async save(id: string, auto = false): Promise<boolean> {
    return this.#save(id, true, auto);
  }

  async #save(id: string, retry: boolean, auto = false): Promise<boolean> {
    const ready = this.#prepare(id);
    if (ready) await ready;
    const doc = this.list.find((d) => d.id === id);
    if (!doc) return false;
    if (doc.path === null) return this.saveAs(id);
    if (doc.lossy) {
      this.bar = { tone: 'info', message: t('bar.lossy') };
      return this.saveAs(id);
    }
    if (doc.linkOnly) {
      this.bar = { tone: 'info', message: t('bar.linkOnly', { name: doc.name }) };
      return this.saveAs(id);
    }
    const refusal = this.validateWrite?.(doc.path, doc.text);
    if (refusal) {
      this.bar = { tone: 'error', message: refusal, docId: doc.id };
      return false;
    }
    const { text, encoding, bom, eol } = doc;
    const expected = doc.mtime > 0 && !doc.missing ? doc.mtime : null;
    const info = await this.#write(doc, doc.path, encoding, bom, expected, auto);
    if (info === 'changed') return this.#changedOnDisk(doc, retry);
    if (!info) return false;
    doc.savedText = text;
    doc.savedEncoding = encoding;
    doc.savedBom = bom;
    doc.savedEol = eol;
    doc.saveFailure = null;
    doc.mixedEol = false;
    doc.encodingChosen = false;
    doc.unencodable = false;
    doc.mtime = info.mtime;
    doc.missing = false;
    this.#conflicts.delete(doc.id);
    if (this.bar?.docId === doc.id || this.bar?.conflictDocId === doc.id || this.bar?.encodingDocId === doc.id) this.bar = null;
    if (!auto) void this.#recent(doc.path, 'file');
    this.afterSave?.(doc);
    this.savedListeners.forEach((f) => f(doc.path));
    return true;
  }

  #defaultName(doc: Doc): string {
    if (doc.path !== null) return doc.name;
    const heading = safeFileName(headingOf(doc.text) ?? '').slice(0, 100).trimEnd();
    return `${heading || doc.untitledName}.md`;
  }

  #defaultDir(doc: Doc): string | null {
    return (doc.path && dirname(doc.path)) || this.folder;
  }

  /** True (with an error bar) when `path` is the file of a different open tab. */
  #blockedByOtherTab(id: string, path: string): boolean {
    const other = this.list.find((d) => d.id !== id && d.path !== null && samePath(d.path, path));
    if (!other) return false;
    this.bar = { tone: 'error', message: t('bar.openElsewhere', { name: other.name }) };
    return true;
  }

  async saveAs(id: string): Promise<boolean> {
    const ready = this.#prepare(id);
    if (ready) await ready;
    const doc = this.list.find((d) => d.id === id);
    if (!doc) return false;
    const path = await dialogSave(this.#defaultName(doc), this.#defaultDir(doc));
    if (!path) return false;
    if (this.#blockedByOtherTab(id, path)) return false;
    const refusal = this.validateWrite?.(path, doc.text);
    if (refusal) {
      this.bar = { tone: 'error', message: refusal, docId: doc.id };
      return false;
    }
    // A lossy file would write U+FFFD over its odd bytes in its old encoding, and an unencodable one would fail
    // again: the copy is plain UTF-8.
    const [encoding, bom] = this.#targetEncoding(doc);
    const { text, eol } = doc;
    const info = await this.#write(doc, path, encoding, bom);
    if (!info || info === 'changed') return false;
    doc.savedEncoding = encoding;
    doc.savedBom = bom;
    doc.savedEol = eol;
    doc.saveFailure = null;
    doc.mixedEol = false;
    doc.encodingChosen = false;
    doc.unencodable = false;
    doc.path = path;
    doc.name = basename(path);
    doc.missing = false;
    this.afterSaveAs?.(doc);
    this.#conflicts.delete(doc.id);
    doc.encoding = encoding;
    doc.bom = bom;
    doc.lossy = false;
    doc.linkOnly = false;
    doc.savedText = text;
    doc.mtime = info.mtime;
    this.bar = null;
    void this.#recent(path, 'file');
    this.afterSave?.(doc);
    this.savedListeners.forEach((f) => f(doc.path));
    return true;
  }

  async saveCopy(id: string): Promise<boolean> {
    const ready = this.#prepare(id);
    if (ready) await ready;
    const doc = this.list.find((d) => d.id === id);
    if (!doc) return false;
    const path = await dialogSave(this.#defaultName(doc), this.#defaultDir(doc));
    if (!path) return false;
    if (this.#blockedByOtherTab(id, path)) return false;
    const refusal = this.validateWrite?.(path, doc.text);
    if (refusal) {
      this.bar = { tone: 'error', message: refusal, docId: doc.id };
      return false;
    }
    const [encoding, bom] = this.#targetEncoding(doc);
    const info = await this.#write(doc, path, encoding, bom);
    return info !== null && info !== 'changed';
  }

  async saveAll(): Promise<boolean> {
    this.beforeRead?.();
    let ok = true;
    for (const d of [...this.dirtyDocs]) if (!(await this.save(d.id))) ok = false;
    return ok;
  }

  /** Reload from disk. Asks first when there are unsaved changes. */
  async revert(id: string): Promise<boolean> {
    this.beforeRead?.();
    const doc = this.list.find((d) => d.id === id);
    if (!doc || doc.path === null) return false;
    if (this.isDirty(id) && (await this.#ask({ kind: 'revert', docId: id })) !== 'discard') return false;
    try {
      this.#apply(doc, await docOpen(doc.path));
      this.#conflicts.delete(id);
      return true;
    } catch (e) {
      this.bar = { tone: 'error', message: t('bar.openFailed', { name: doc.name, reason: this.#openReason(asDocError(e)) }) };
      return false;
    }
  }

  /** Make `doc` match what was just read from its file. */
  #apply(doc: Doc, l: LoadedDoc): void {
    Object.assign(doc, {
      text: l.text,
      savedText: l.text,
      encoding: l.encoding,
      bom: l.bom,
      eol: l.eol,
      savedEncoding: l.encoding,
      savedBom: l.bom,
      savedEol: l.eol,
      saveFailure: null,
      encodingChosen: false,
      unencodable: false,
      mixedEol: l.mixedEol,
      lossy: l.lossy,
      mtime: l.mtime,
      missing: false,
      linkOnly: l.linkOnly === true,
    });
  }

  #ask(prompt: Prompt): Promise<PromptAnswer> {
    this.#promptDone?.('cancel');
    return new Promise((resolve) => {
      this.prompt = prompt;
      this.#promptDone = (a) => {
        this.#promptDone = null;
        this.prompt = null;
        resolve(a);
      };
    });
  }

  answerPrompt(answer: PromptAnswer): void {
    this.#promptDone?.(answer);
  }

  /** Remove a tab with no questions asked. The app always keeps one tab. */
  discard(id: string): void {
    const i = this.list.findIndex((d) => d.id === id);
    if (i === -1) return;
    const { path, linkOnly } = this.list[i]!;
    if (path !== null && !linkOnly) this.closed = [...this.closed.filter((p) => !samePath(p, path)), path].slice(-20);
    this.#conflicts.delete(id);
    if (this.compare?.docId === id) this.compare = null;
    if (this.bar?.conflictDocId === id) this.bar = null;
    this.list.splice(i, 1);
    if (this.list.length === 0) this.newUntitled();
    else if (this.activeId === id) this.activeId = this.list[Math.min(i, this.list.length - 1)]!.id;
  }

  /** Close a tab, asking first if it has unsaved changes. True when it closed. */
  async close(id: string): Promise<boolean> {
    this.beforeRead?.();
    if (!this.list.some((d) => d.id === id)) return false;
    if (this.isDirty(id)) {
      const answer = await this.#ask({ kind: 'close', docId: id });
      if (answer === 'cancel') return false;
      if (answer === 'save') {
        if (!(await this.save(id))) return false;
        // Edited while the save was in flight: keep the tab.
        if (this.isDirty(id)) {
          this.#redirtied = true;
          return false;
        }
      }
    }
    this.discard(id);
    return true;
  }

  /** Close every tab, one at a time; stops when the user cancels. */
  async closeAll(): Promise<boolean> {
    return this.#closeEach([...this.list]);
  }

  /** Close every tab but this one and the pinned ones. */
  async closeOthers(id: string): Promise<boolean> {
    return this.#closeEach(this.list.filter((d) => d.id !== id && !d.pinned), id);
  }

  /** Close the tabs after this one; pinned ones stay. */
  async closeRight(id: string): Promise<boolean> {
    return this.#closeEach(this.list.slice(this.list.findIndex((d) => d.id === id) + 1).filter((d) => !d.pinned), id);
  }

  /** `stay`: the tab to show once the others are gone. */
  async #closeEach(docs: Doc[], stay?: string): Promise<boolean> {
    this.beforeRead?.();
    for (const d of docs) {
      if (!this.list.some((x) => x.id === d.id)) continue;
      // Shown only when there is a question about it.
      if (stay === undefined || this.isDirty(d.id)) this.activeId = d.id;
      if (!(await this.close(d.id))) return false;
    }
    if (stay !== undefined) this.activate(stay);
    return true;
  }

  /** Ask what to do with unsaved work before the app exits. True when it may exit. */
  requestQuit(): Promise<boolean> {
    this.beforeRead?.();
    if (!this.#quitting) this.beforeQuit?.();
    this.#quitting ??= this.#runQuit()
      .then(async (ok) => {
        if (ok) await this.#endSession();
        return ok;
      })
      .finally(() => (this.#quitting = null));
    return this.#quitting;
  }

  /** The user is done: what is left is deliberate, so nothing is restored on the next launch. */
  async #endSession(): Promise<void> {
    this.exiting = true;
    try {
      await recoveryClear();
    } catch {
      // Without the backend there is nothing saved to clear.
    }
  }

  async #runQuit(): Promise<boolean> {
    const dirty = this.dirtyDocs;
    if (dirty.length === 0) return true;
    if (dirty.length === 1) {
      this.activeId = dirty[0]!.id;
      this.#redirtied = false;
      const closed = await this.close(dirty[0]!.id);
      // Edited during the save: ask again about that document.
      if (!closed && this.#redirtied) return this.#runQuit();
      return closed;
    }
    const prompt: QuitPrompt = { docs: dirty.map((d) => ({ id: d.id, name: d.name })) };
    const [answer, ids] = await new Promise<[PromptAnswer, string[]]>((resolve) => {
      this.quit = prompt;
      this.#quitDone = (a, checked) => {
        this.#quitDone = null;
        this.quit = null;
        resolve([a, checked]);
      };
    });
    if (answer === 'cancel') return false;
    if (answer === 'discard') return true;
    for (const id of ids) {
      this.activeId = id;
      if (!(await this.save(id))) return false;
    }
    if (ids.some((id) => this.isDirty(id))) return this.#runQuit();
    return true;
  }

  /** `ids` are the documents left checked; only used for `save`. */
  answerQuit(answer: PromptAnswer, ids: string[] = []): void {
    this.#quitDone?.(answer, ids);
  }

  dismissBar(): void {
    this.bar = null;
  }

  /** An information bar that goes away by itself. */
  #flash(message: string): void {
    this.bar = { tone: 'info', message };
    const shown = this.bar;
    setTimeout(() => {
      if (this.bar === shown) this.bar = null;
    }, INFO_BAR_MS);
  }

  // --- Changes made to a file by another program ---------------------------------------------

  #byPath(path: string): Doc | undefined {
    return this.list.find((d) => d.path !== null && samePath(d.path, path));
  }

  /** React to `doc://changed`. */
  async handleExternal(path: string, kind: 'modified' | 'deleted'): Promise<void> {
    this.beforeRead?.();
    const found = this.#byPath(path);
    if (!found) return;
    if (kind === 'deleted') return this.#markMissing(found);
    let l: LoadedDoc;
    try {
      l = await docOpen(found.path!);
    } catch (e) {
      if (asDocError(e).kind === 'NotFound') this.#markMissing(found);
      return;
    }
    // The tab may have been closed, saved or edited while the file was being read.
    const d = this.#byPath(path);
    if (!d) return;
    if (!d.missing && l.text === d.savedText) {
      d.mtime = l.mtime;
      return;
    }
    if (l.text === d.text) {
      // Someone wrote exactly what is on screen.
      this.#apply(d, l);
      this.#conflicts.delete(d.id);
      return;
    }
    if (!this.#dirty(d)) {
      this.#apply(d, l);
      this.#flash(t('bar.reloaded', { name: d.name }));
      return;
    }
    this.#conflicts.set(d.id, l);
    if (!this.bar?.conflictDocId || this.bar.conflictDocId === d.id) this.#showConflict(d.id);
  }

  #markMissing(d: Doc): void {
    d.missing = true;
    this.#conflicts.delete(d.id);
    if (this.bar?.conflictDocId === d.id) this.bar = null;
    this.bar = { tone: 'warning', message: t('bar.deleted', { name: d.name }), docId: d.id };
  }

  #showConflict(id: string): void {
    const d = this.list.find((x) => x.id === id);
    if (!d || !this.#conflicts.has(id)) return;
    this.bar = { tone: 'warning', message: t('bar.changedOnDisk', { name: d.name }), conflictDocId: id };
  }

  #showPendingConflict(id: string): void {
    if (this.#conflicts.has(id) && (this.bar === null || this.bar.tone === 'info')) this.#showConflict(id);
  }

  #resolved(id: string): void {
    this.#conflicts.delete(id);
    if (this.bar?.conflictDocId === id) this.bar = null;
  }

  /** Conflict: keep my text. It stays unsaved; the disk version's timestamp is noted so a further change is noticed. */
  keepMine(id: string): void {
    const d = this.list.find((x) => x.id === id);
    const disk = this.#conflicts.get(id);
    if (d && disk) d.mtime = disk.mtime;
    this.#resolved(id);
  }

  /** Conflict: replace my text with the file's. */
  async loadFromDisk(id: string): Promise<void> {
    const d = this.list.find((x) => x.id === id);
    if (!d || d.path === null) return;
    try {
      this.#apply(d, await docOpen(d.path));
      this.#resolved(id);
    } catch (e) {
      const err = asDocError(e);
      if (err.kind === 'NotFound') return this.#markMissing(d);
      this.bar = { tone: 'error', message: t('bar.openFailed', { name: d.name, reason: this.#openReason(err) }) };
    }
  }

  /** Conflict: show my text against the file's. */
  async compareWithDisk(id: string): Promise<void> {
    const d = this.list.find((x) => x.id === id);
    const disk = this.#conflicts.get(id);
    if (!d || !disk) return;
    try {
      this.compare = { docId: id, name: d.name, lines: await diffLines(d.text, disk.text) };
    } catch {
      this.bar = { tone: 'error', message: t('bar.compareFailed', { name: d.name }) };
    }
  }

  /** My unsaved text against the file as it is on the disk now, to look at. */
  async compareWithSaved(id: string): Promise<void> {
    this.beforeRead?.();
    const d = this.list.find((x) => x.id === id);
    if (!d || d.path === null) return;
    try {
      const disk = await docOpen(d.path);
      this.compare = { docId: id, name: d.name, lines: await diffLines(d.text, disk.text), readOnly: true };
    } catch {
      this.bar = { tone: 'error', message: t('bar.compareFailed', { name: d.name }) };
    }
  }

  async resolveCompare(choice: 'mine' | 'disk'): Promise<void> {
    const c = this.compare;
    if (!c) return;
    this.compare = null;
    if (choice === 'mine') this.keepMine(c.docId);
    else await this.loadFromDisk(c.docId);
  }

  closeCompare(): void {
    this.compare = null;
  }

  // --- Hot exit ---------------------------------------------------------------------------------

  /** Everything unsaved, in the form the backend keeps for the next launch. */
  snapshot(): SnapshotDoc[] {
    this.beforeRead?.();
    return this.dirtyDocs.map((d) => ({
      id: d.id,
      path: d.path,
      name: d.name,
      text: d.text,
      encoding: d.encoding,
      bom: d.bom,
      eol: d.eol,
      savedMtime: d.path === null ? null : d.mtime,
    }));
  }

  /** Reopen the documents that were unsaved when the app last stopped. Returns how many came back. */
  async recoverSession(): Promise<number> {
    let snaps: SnapshotDoc[];
    try {
      snaps = await recoveryList();
    } catch (e) {
      // The backend names where the unread snapshot is now (moved aside, never deleted): say so.
      this.recoveryFailed = true;
      const kept = typeof e === 'string' && /[\\/]/.test(e) ? e : null;
      this.bar = { tone: 'error', message: kept ? t('bar.recoveryFailedKept', { path: kept }) : t('bar.recoveryFailed') };
      return 0;
    }
    if (snaps.length === 0) return 0;
    const replace = this.#starter();
    // The untouched starter tab gives way to what was recovered.
    if (replace) this.list = this.list.filter((d) => d.id !== replace);
    let first: string | null = null;
    let conflictId: string | null = null;
    for (const s of snaps) {
      let saved = '';
      let mtime = s.savedMtime ?? 0;
      let disk: LoadedDoc | null = null;
      let onDisk: Pick<LoadedDoc, 'encoding' | 'bom' | 'eol'> = s;
      if (s.path !== null) {
        try {
          const l = await docOpen(s.path);
          saved = l.text;
          mtime = l.mtime;
          onDisk = l;
          // The file changed since the snapshot was taken: not a plain edit of what is on disk now.
          if (s.savedMtime !== null && s.savedMtime !== l.mtime && l.text !== s.text) disk = l;
        } catch {
          // The file is gone: the recovered text stays unsaved and saving recreates it.
        }
      }
      const untitledName = s.path === null ? this.#nextUntitledName() : '';
      const id = this.#add({
        path: s.path,
        name: s.path !== null ? basename(s.path) : (headingTitle(s.text) ?? untitledName),
        untitledName,
        text: s.text,
        savedText: saved,
        encoding: s.encoding,
        bom: s.bom,
        eol: s.eol,
        savedEncoding: onDisk.encoding,
        savedBom: onDisk.bom,
        savedEol: onDisk.eol,
        mixedEol: false,
        lossy: false,
        mtime,
        missing: false,
      });
      first ??= id;
      if (disk) {
        this.#conflicts.set(id, disk);
        conflictId ??= id;
      }
    }
    if (first) this.activeId = first;
    this.bar = {
      tone: 'info',
      message: t(snaps.length === 1 ? 'bar.recoveredOne' : 'bar.recovered', { count: snaps.length }),
    };
    if (conflictId) this.#showConflict(conflictId);
    return snaps.length;
  }
}

export const documents = new Documents();

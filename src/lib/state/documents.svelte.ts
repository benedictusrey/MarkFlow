// Open documents, tabs and the open/save/close flows.
import { t } from '../i18n/t';
import {
  asDocError,
  dialogOpen,
  dialogSave,
  docOpen,
  docSave,
  recentAdd,
  type DocErrorInfo,
  type Eol,
} from '../ipc/api';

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
}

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
  tone: 'info' | 'error';
  message: string;
  /** When set, the bar offers "Save as…" for this document. */
  docId?: string;
}

export function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function dirname(path: string): string | null {
  const i = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return i > 0 ? path.slice(0, i) : null;
}

/** Windows paths are case-insensitive and accept both separators. */
const samePath = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

class Documents {
  list: Doc[] = $state([]);
  activeId = $state('');
  prompt: Prompt | null = $state(null);
  quit: QuitPrompt | null = $state(null);
  bar: Bar | null = $state(null);
  /** Folder chosen with Open folder; the sidebar reads it in a later task. */
  folder: string | null = $state(null);

  #seq = 0;
  #redirtied = false;
  #quitting: Promise<boolean> | null = null;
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
    this.folder = null;
    this.newUntitled();
  }

  get active(): Doc {
    return this.list.find((d) => d.id === this.activeId) ?? this.list[0]!;
  }

  isDirty(id: string): boolean {
    const d = this.list.find((x) => x.id === id);
    return !!d && d.text !== d.savedText;
  }

  get dirtyDocs(): Doc[] {
    return this.list.filter((d) => d.text !== d.savedText);
  }

  setText(id: string, text: string): void {
    const d = this.list.find((x) => x.id === id);
    if (d) d.text = text;
  }

  activate(id: string): void {
    if (this.list.some((d) => d.id === id)) this.activeId = id;
  }

  /** Activate the tab `delta` places from the active one, wrapping. */
  cycle(delta: number): void {
    const n = this.list.length;
    if (n < 2) return;
    const i = this.list.findIndex((d) => d.id === this.activeId);
    this.activeId = this.list[(i + delta + n) % n]!.id;
  }

  move(from: number, to: number): void {
    if (from === to || from < 0 || to < 0 || from >= this.list.length || to >= this.list.length) return;
    const [d] = this.list.splice(from, 1);
    this.list.splice(to, 0, d!);
  }

  #nextUntitledName(): string {
    const used = new Set<number>();
    for (const d of this.list) {
      if (d.path !== null) continue;
      const m = /^Untitled(?: (\d+))?$/.exec(d.name);
      if (m) used.add(m[1] ? Number(m[1]) : 1);
    }
    let n = 1;
    while (used.has(n)) n++;
    return n === 1 ? t('doc.untitled') : t('doc.untitledN', { n });
  }

  #add(doc: Omit<Doc, 'id'>): string {
    const id = `d${++this.#seq}`;
    this.list.push({ id, ...doc });
    this.activeId = id;
    return id;
  }

  newUntitled(): string {
    return this.#add({
      path: null,
      name: this.#nextUntitledName(),
      text: '',
      savedText: '',
      encoding: 'utf-8',
      bom: false,
      eol: 'lf',
      mixedEol: false,
      lossy: false,
      mtime: 0,
    });
  }

  /** Open `path`, or ask for files when none is given. Returns the document id (the last one opened). */
  async open(path?: string): Promise<string | null> {
    if (path === undefined) {
      const picked = await dialogOpen('file', true);
      let last: string | null = null;
      for (const p of picked) last = (await this.open(p)) ?? last;
      return last;
    }
    const existing = this.list.find((d) => d.path !== null && samePath(d.path, path));
    if (existing) {
      this.activeId = existing.id;
      return existing.id;
    }
    try {
      const l = await docOpen(path);
      // A lone, untouched Untitled tab gives way to the file.
      const lone = this.list.length === 1 ? this.list[0]! : null;
      const replace = lone && lone.path === null && lone.text === '' && lone.savedText === '' ? lone.id : null;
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
      });
      if (replace) this.list = this.list.filter((d) => d.id !== replace);
      void this.#recent(l.path, 'file');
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
    const key = `reason.${err.kind}`;
    const s = t(key);
    return s === key ? t('reason.Io') : s;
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

  /** Write `doc` to `path`; on failure raise the error bar for `doc` and return null. */
  async #write(doc: Doc, path: string, encoding: string, bom: boolean) {
    try {
      return await docSave(path, doc.text, encoding, bom, doc.eol);
    } catch (e) {
      this.bar = {
        tone: 'error',
        message: t('bar.saveFailed', { name: doc.name, reason: this.#saveReason(asDocError(e)) }),
        docId: doc.id,
      };
      return null;
    }
  }

  async save(id: string): Promise<boolean> {
    const doc = this.list.find((d) => d.id === id);
    if (!doc) return false;
    if (doc.path === null) return this.saveAs(id);
    if (doc.lossy) {
      this.bar = { tone: 'info', message: t('bar.lossy') };
      return this.saveAs(id);
    }
    const text = doc.text;
    const info = await this.#write(doc, doc.path, doc.encoding, doc.bom);
    if (!info) return false;
    doc.savedText = text;
    doc.mtime = info.mtime;
    if (this.bar?.docId === doc.id) this.bar = null;
    void this.#recent(doc.path, 'file');
    return true;
  }

  #defaultName(doc: Doc): string {
    return doc.path === null ? `${doc.name}.md` : doc.name;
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
    const doc = this.list.find((d) => d.id === id);
    if (!doc) return false;
    const path = await dialogSave(this.#defaultName(doc), this.#defaultDir(doc));
    if (!path) return false;
    if (this.#blockedByOtherTab(id, path)) return false;
    // A lossy file would write U+FFFD over its odd bytes in its old encoding; the copy is plain UTF-8.
    const [encoding, bom] = doc.lossy ? ['utf-8', false] : [doc.encoding, doc.bom];
    const text = doc.text;
    const info = await this.#write(doc, path, encoding, bom);
    if (!info) return false;
    doc.path = path;
    doc.name = basename(path);
    doc.encoding = encoding;
    doc.bom = bom;
    doc.lossy = false;
    doc.savedText = text;
    doc.mtime = info.mtime;
    this.bar = null;
    void this.#recent(path, 'file');
    return true;
  }

  async saveCopy(id: string): Promise<boolean> {
    const doc = this.list.find((d) => d.id === id);
    if (!doc) return false;
    const path = await dialogSave(this.#defaultName(doc), this.#defaultDir(doc));
    if (!path) return false;
    if (this.#blockedByOtherTab(id, path)) return false;
    const [encoding, bom] = doc.lossy ? ['utf-8', false] : [doc.encoding, doc.bom];
    return (await this.#write(doc, path, encoding, bom)) !== null;
  }

  async saveAll(): Promise<boolean> {
    let ok = true;
    for (const d of [...this.dirtyDocs]) if (!(await this.save(d.id))) ok = false;
    return ok;
  }

  /** Reload from disk. Asks first when there are unsaved changes. */
  async revert(id: string): Promise<boolean> {
    const doc = this.list.find((d) => d.id === id);
    if (!doc || doc.path === null) return false;
    if (this.isDirty(id) && (await this.#ask({ kind: 'revert', docId: id })) !== 'discard') return false;
    try {
      const l = await docOpen(doc.path);
      Object.assign(doc, {
        text: l.text,
        savedText: l.text,
        encoding: l.encoding,
        bom: l.bom,
        eol: l.eol,
        mixedEol: l.mixedEol,
        lossy: l.lossy,
        mtime: l.mtime,
      });
      return true;
    } catch (e) {
      this.bar = { tone: 'error', message: t('bar.openFailed', { name: doc.name, reason: this.#openReason(asDocError(e)) }) };
      return false;
    }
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
    this.list.splice(i, 1);
    if (this.list.length === 0) this.newUntitled();
    else if (this.activeId === id) this.activeId = this.list[Math.min(i, this.list.length - 1)]!.id;
  }

  /** Close a tab, asking first if it has unsaved changes. True when it closed. */
  async close(id: string): Promise<boolean> {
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
    for (const d of [...this.list]) {
      if (!this.list.some((x) => x.id === d.id)) continue;
      this.activeId = d.id;
      if (!(await this.close(d.id))) return false;
    }
    return true;
  }

  /** Ask what to do with unsaved work before the app exits. True when it may exit. */
  requestQuit(): Promise<boolean> {
    this.#quitting ??= this.#runQuit().finally(() => (this.#quitting = null));
    return this.#quitting;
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
}

export const documents = new Documents();

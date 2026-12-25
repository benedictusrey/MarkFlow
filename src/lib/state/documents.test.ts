import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { documents } from './documents.svelte';

interface Calls {
  saves: Array<{ path: string; text: string; encoding: string; bom: boolean; eol: string }>;
  recent: Array<{ path: string; kind: string }>;
  saveDialogs: number;
  opens: string[];
}

let calls: Calls;
let files: Record<string, Partial<{ text: string; encoding: string; bom: boolean; eol: string; lossy: boolean; linkOnly: boolean }>>;
let saveDialogAnswers: Array<string | null>;
let saveError: { kind: string; message: string; backup?: string } | null;
let saveErrorOnce: { kind: string; message: string } | null;
let expectedMtimes: Array<number | null | undefined>;

function loaded(path: string) {
  const f = files[path];
  if (!f) throw { kind: 'NotFound', message: 'The file or folder no longer exists.' };
  return {
    path,
    text: 'text' in f ? f.text : '',
    encoding: f.encoding ?? 'utf-8',
    bom: f.bom ?? false,
    eol: f.eol ?? 'lf',
    mixedEol: false,
    lossy: f.lossy ?? false,
    mtime: 1000,
    linkOnly: f.linkOnly ?? false,
  };
}

beforeEach(() => {
  calls = { saves: [], recent: [], saveDialogs: 0, opens: [] };
  files = {};
  saveDialogAnswers = [];
  saveError = null;
  saveErrorOnce = null;
  expectedMtimes = [];
  mockIPC((cmd, args) => {
    const a = args as Record<string, any>;
    switch (cmd) {
      case 'doc_open':
        calls.opens.push(a.path);
        if (a.path.startsWith('C:/secret/')) throw { kind: 'PathNotGranted', message: 'MarkFlow has not been given access to that file or folder.' };
        return loaded(a.path);
      case 'doc_save':
        expectedMtimes.push(a.expectedMtime);
        if (saveErrorOnce) {
          const e = saveErrorOnce;
          saveErrorOnce = null;
          throw e;
        }
        if (saveError) throw saveError;
        calls.saves.push({ path: a.path, text: a.text, encoding: a.encoding, bom: a.bom, eol: a.eol });
        return { mtime: 2000, size: a.text.length };
      case 'dialog_save':
        calls.saveDialogs++;
        return saveDialogAnswers.shift() ?? null;
      case 'recent_add':
        calls.recent.push({ path: a.path, kind: a.kind });
        return null;
      default:
        throw new Error('unexpected command ' + cmd);
    }
  });
  documents.reset();
});

afterEach(() => clearMocks());

describe('documents store', () => {
  it('starts with one Untitled document', () => {
    expect(documents.list.map((d) => d.name)).toEqual(['Untitled']);
    expect(documents.active.id).toBe(documents.list[0]!.id);
  });

  it('dirty flag clears on save and returns on edit', async () => {
    files['C:/n/a.md'] = { text: 'hello' };
    const id = (await documents.open('C:/n/a.md'))!;
    expect(documents.isDirty(id)).toBe(false);
    documents.setText(id, 'hello world');
    expect(documents.isDirty(id)).toBe(true);
    expect(await documents.save(id)).toBe(true);
    expect(documents.isDirty(id)).toBe(false);
    expect(calls.saves).toEqual([{ path: 'C:/n/a.md', text: 'hello world', encoding: 'utf-8', bom: false, eol: 'lf' }]);
    documents.setText(id, 'again');
    expect(documents.isDirty(id)).toBe(true);
  });

  it('saves with the document own encoding, bom and eol', async () => {
    files['C:/n/w.md'] = { text: 'x', encoding: 'utf-16le', bom: true, eol: 'crlf' };
    const id = (await documents.open('C:/n/w.md'))!;
    documents.setText(id, 'y');
    await documents.save(id);
    expect(calls.saves[0]).toMatchObject({ encoding: 'utf-16le', bom: true, eol: 'crlf' });
  });

  it('a failed save keeps the document dirty and raises the error bar', async () => {
    files['C:/n/a.md'] = { text: 'hello' };
    const id = (await documents.open('C:/n/a.md'))!;
    documents.setText(id, 'changed');
    saveError = { kind: 'ReadOnly', message: 'The file is read-only.' };
    expect(await documents.save(id)).toBe(false);
    expect(documents.isDirty(id)).toBe(true);
    expect(documents.bar?.tone).toBe('error');
    expect(documents.bar?.message).toBe("Couldn't save a.md: the file is read-only. Save a copy somewhere else?");
    expect(documents.bar?.docId).toBe(id);
  });

  it('Save on an untitled document routes to Save as', async () => {
    const id = documents.active.id;
    documents.setText(id, 'draft');
    saveDialogAnswers = ['C:/n/draft.md'];
    expect(await documents.save(id)).toBe(true);
    expect(calls.saveDialogs).toBe(1);
    expect(calls.saves[0]).toMatchObject({ path: 'C:/n/draft.md', text: 'draft' });
    expect(documents.active.name).toBe('draft.md');
    expect(documents.active.path).toBe('C:/n/draft.md');
    expect(documents.isDirty(id)).toBe(false);
    expect(calls.recent).toEqual([{ path: 'C:/n/draft.md', kind: 'file' }]);
  });

  it('cancelling Save as leaves the document untouched', async () => {
    const id = documents.active.id;
    documents.setText(id, 'draft');
    saveDialogAnswers = [null];
    expect(await documents.save(id)).toBe(false);
    expect(calls.saves).toEqual([]);
    expect(documents.active.path).toBeNull();
    expect(documents.isDirty(id)).toBe(true);
  });

  it('Save on a lossy document routes to Save as, writes utf-8 and clears lossy', async () => {
    files['C:/n/odd.md'] = { text: 'a\uFFFDb', encoding: 'windows-1252', bom: true, lossy: true };
    const id = (await documents.open('C:/n/odd.md'))!;
    documents.setText(id, 'a\uFFFDb!');
    saveDialogAnswers = ['C:/n/copy.md'];
    expect(await documents.save(id)).toBe(true);
    expect(calls.saveDialogs).toBe(1);
    expect(calls.saves[0]).toMatchObject({ path: 'C:/n/copy.md', encoding: 'utf-8', bom: false });
    const d = documents.list.find((x) => x.id === id)!;
    expect(d.lossy).toBe(false);
    expect(d.path).toBe('C:/n/copy.md');
  });

  it('Save on a tab opened from a link routes to Save as and says why; the chosen file then saves normally', async () => {
    files['C:/n/linked.md'] = { text: 'linked', linkOnly: true };
    const id = (await documents.open('C:/n/linked.md'))!;
    documents.setText(id, 'linked, edited');
    saveDialogAnswers = [null];
    expect(await documents.save(id)).toBe(false);
    expect(calls.saveDialogs).toBe(1);
    expect(calls.saves).toEqual([]);
    expect(documents.bar).toMatchObject({ tone: 'info', message: 'linked.md was opened from a link, so MarkFlow can only read it. Choose where to save it.' });
    saveDialogAnswers = ['C:/n/linked.md'];
    expect(await documents.save(id)).toBe(true);
    expect(calls.saveDialogs).toBe(2);
    expect(calls.saves[0]).toMatchObject({ path: 'C:/n/linked.md', text: 'linked, edited' });
    const d = documents.list.find((x) => x.id === id)!;
    expect(d.linkOnly).toBe(false);
    documents.setText(id, 'again');
    expect(await documents.save(id)).toBe(true);
    expect(calls.saveDialogs).toBe(2);
  });

  it('Save as retitles the tab and keeps encoding, bom and eol', async () => {
    files['C:/n/a.md'] = { text: 'x', encoding: 'utf-16le', bom: true, eol: 'crlf' };
    const id = (await documents.open('C:/n/a.md'))!;
    saveDialogAnswers = ['C:/n/b.md'];
    expect(await documents.saveAs(id)).toBe(true);
    expect(documents.list.find((d) => d.id === id)).toMatchObject({ name: 'b.md', path: 'C:/n/b.md', encoding: 'utf-16le', bom: true, eol: 'crlf' });
  });

  it('saveCopy writes elsewhere without changing the document', async () => {
    files['C:/n/a.md'] = { text: 'x' };
    const id = (await documents.open('C:/n/a.md'))!;
    documents.setText(id, 'y');
    saveDialogAnswers = ['C:/n/copy.md'];
    expect(await documents.saveCopy(id)).toBe(true);
    expect(calls.saves[0]).toMatchObject({ path: 'C:/n/copy.md', text: 'y' });
    const d = documents.list.find((x) => x.id === id)!;
    expect(d.path).toBe('C:/n/a.md');
    expect(documents.isDirty(id)).toBe(true);
  });

  it('opening an already-open path activates its tab', async () => {
    files['C:/n/a.md'] = { text: 'a' };
    files['C:/n/b.md'] = { text: 'b' };
    const a = (await documents.open('C:/n/a.md'))!;
    await documents.open('C:/n/b.md');
    expect(documents.active.path).toBe('C:/n/b.md');
    expect(await documents.open('c:\\n\\A.md')).toBe(a);
    expect(documents.activeId).toBe(a);
    expect(calls.opens).toEqual(['C:/n/a.md', 'C:/n/b.md']);
  });

  it('opening a file replaces a pristine untitled document', async () => {
    files['C:/n/a.md'] = { text: 'a' };
    await documents.open('C:/n/a.md');
    expect(documents.list.map((d) => d.name)).toEqual(['a.md']);
  });

  it('opening a missing file shows "Couldn\'t find" and adds no tab', async () => {
    expect(await documents.open('C:/n/nope.md')).toBeNull();
    expect(documents.bar?.message).toBe("Couldn't find C:/n/nope.md");
    expect(documents.list).toHaveLength(1);
  });

  it('a path MarkFlow was not given shows a calm bar that says how to open it, and adds no tab', async () => {
    expect(await documents.open('C:/secret/x.md')).toBeNull();
    expect(documents.bar).toMatchObject({ tone: 'error' });
    expect(documents.bar?.message).toBe("Couldn't open x.md: MarkFlow hasn't been given access to it. Choose it with Open.");
    expect(documents.list).toHaveLength(1);
  });

  it('a save MarkFlow was not given access to says to use Save as', async () => {
    files['C:/n/a.md'] = { text: 'a' };
    const id = (await documents.open('C:/n/a.md'))!;
    documents.setText(id, 'b');
    saveError = { kind: 'PathNotGranted', message: 'x' };
    expect(await documents.save(id)).toBe(false);
    expect(documents.bar?.message).toBe("Couldn't save a.md: MarkFlow hasn't been given access to that file, so use Save as to choose where it goes. Save a copy somewhere else?");
  });

  it('untitled numbering fills the lowest gap', () => {
    documents.newUntitled();
    documents.newUntitled();
    expect(documents.list.map((d) => d.name)).toEqual(['Untitled', 'Untitled 2', 'Untitled 3']);
    documents.discard(documents.list[1]!.id);
    documents.newUntitled();
    expect(documents.list.map((d) => d.name)).toEqual(['Untitled', 'Untitled 3', 'Untitled 2']);
  });

  it('closing the last tab leaves a fresh Untitled', async () => {
    const old = documents.active.id;
    expect(await documents.close(old)).toBe(true);
    expect(documents.list).toHaveLength(1);
    expect(documents.active.id).not.toBe(old);
    expect(documents.active.name).toBe('Untitled');
  });

  it('closing a dirty document requests the prompt; Cancel keeps it open', async () => {
    const id = documents.active.id;
    documents.setText(id, 'unsaved');
    const closing = documents.close(id);
    expect(documents.prompt).toMatchObject({ kind: 'close', docId: id });
    documents.answerPrompt('cancel');
    expect(await closing).toBe(false);
    expect(documents.list.some((d) => d.id === id)).toBe(true);
    expect(documents.prompt).toBeNull();
  });

  it("Don't save closes a dirty document without writing", async () => {
    const id = documents.newUntitled();
    documents.setText(id, 'unsaved');
    const closing = documents.close(id);
    documents.answerPrompt('discard');
    expect(await closing).toBe(true);
    expect(documents.list.some((d) => d.id === id)).toBe(false);
    expect(calls.saves).toEqual([]);
  });

  it('Save in the prompt saves then closes; a failed save keeps it open', async () => {
    files['C:/n/a.md'] = { text: 'a' };
    const id = (await documents.open('C:/n/a.md'))!;
    documents.setText(id, 'b');
    saveError = { kind: 'DiskFull', message: 'The disk is full.' };
    const closing = documents.close(id);
    documents.answerPrompt('save');
    expect(await closing).toBe(false);
    expect(documents.list.some((d) => d.id === id)).toBe(true);
    expect(documents.bar?.message).toContain('the disk is full');
  });

  it('closing a clean document does not prompt', async () => {
    const id = documents.newUntitled();
    expect(await documents.close(id)).toBe(true);
    expect(documents.prompt).toBeNull();
  });

  it('revert reloads from disk, confirming only when dirty', async () => {
    files['C:/n/a.md'] = { text: 'disk' };
    const id = (await documents.open('C:/n/a.md'))!;
    documents.setText(id, 'edited');
    const reverting = documents.revert(id);
    expect(documents.prompt).toMatchObject({ kind: 'revert', docId: id });
    documents.answerPrompt('discard');
    expect(await reverting).toBe(true);
    expect(documents.list.find((d) => d.id === id)!.text).toBe('disk');
    expect(documents.isDirty(id)).toBe(false);
    expect(await documents.revert(id)).toBe(true);
    expect(documents.prompt).toBeNull();
  });

  it('quit with one dirty document asks about that document only', async () => {
    const a = documents.active.id;
    documents.newUntitled();
    documents.setText(a, 'x');
    const quitting = documents.requestQuit();
    expect(documents.prompt).toMatchObject({ kind: 'close', docId: a });
    documents.answerPrompt('discard');
    expect(await quitting).toBe(true);
  });

  it('quit with several dirty documents shows one list; Save saves the checked ones', async () => {
    files['C:/n/a.md'] = { text: 'a' };
    files['C:/n/b.md'] = { text: 'b' };
    const a = (await documents.open('C:/n/a.md'))!;
    const b = (await documents.open('C:/n/b.md'))!;
    documents.setText(a, 'a2');
    documents.setText(b, 'b2');
    const quitting = documents.requestQuit();
    expect(documents.quit?.docs.map((d) => d.id)).toEqual([a, b]);
    documents.answerQuit('save', [b]);
    expect(await quitting).toBe(true);
    expect(calls.saves.map((s) => s.path)).toEqual(['C:/n/b.md']);
  });

  it('quit Cancel keeps the app open', async () => {
    const a = documents.active.id;
    const b = documents.newUntitled();
    documents.setText(a, 'x');
    documents.setText(b, 'y');
    const quitting = documents.requestQuit();
    documents.answerQuit('cancel');
    expect(await quitting).toBe(false);
  });
});

describe('save targets and in-flight edits', () => {
  it('Save as onto a path open in another tab writes nothing and shows an error', async () => {
    files['C:/n/a.md'] = { text: 'a' };
    files['C:/n/b.md'] = { text: 'b' };
    const a = (await documents.open('C:/n/a.md'))!;
    await documents.open('C:/n/b.md');
    saveDialogAnswers = ['c:\\n\\B.md'];
    expect(await documents.saveAs(a)).toBe(false);
    expect(calls.saves).toEqual([]);
    expect(documents.bar?.tone).toBe('error');
    expect(documents.bar?.message).toBe('b.md is open in another tab. Close it first or choose another name.');
    expect(documents.list.find((d) => d.id === a)!.path).toBe('C:/n/a.md');
  });

  it('Save a copy onto a path open in another tab writes nothing; onto its own path it saves', async () => {
    files['C:/n/a.md'] = { text: 'a' };
    files['C:/n/b.md'] = { text: 'b' };
    const a = (await documents.open('C:/n/a.md'))!;
    await documents.open('C:/n/b.md');
    saveDialogAnswers = ['C:/n/b.md', 'C:/n/a.md'];
    expect(await documents.saveCopy(a)).toBe(false);
    expect(calls.saves).toEqual([]);
    expect(await documents.saveAs(a)).toBe(true);
    expect(calls.saves.map((s) => s.path)).toEqual(['C:/n/a.md']);
  });

  it('an edit made while a close-save is in flight keeps the tab open and dirty', async () => {
    files['C:/n/a.md'] = { text: 'a' };
    const id = (await documents.open('C:/n/a.md'))!;
    documents.setText(id, 'b');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let started!: () => void;
    const saving = new Promise<void>((r) => (started = r));
    mockIPC(async (cmd, args) => {
      if (cmd === 'doc_save') {
        started();
        await gate;
        return { mtime: 3, size: 1 };
      }
      return cmd === 'recent_add' ? null : (args as unknown);
    });
    const closing = documents.close(id);
    documents.answerPrompt('save');
    await saving;
    documents.setText(id, 'b plus more');
    release();
    expect(await closing).toBe(false);
    expect(documents.list.some((d) => d.id === id)).toBe(true);
    expect(documents.isDirty(id)).toBe(true);
  });

  it('quit asks again when the document was edited during its save', async () => {
    files['C:/n/a.md'] = { text: 'a' };
    const id = (await documents.open('C:/n/a.md'))!;
    documents.setText(id, 'b');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let started!: () => void;
    const saving = new Promise<void>((r) => (started = r));
    mockIPC(async (cmd) => {
      if (cmd === 'doc_save') {
        started();
        await gate;
        return { mtime: 3, size: 1 };
      }
      return null;
    });
    const quitting = documents.requestQuit();
    expect(documents.requestQuit()).toBe(quitting);
    documents.answerPrompt('save');
    await saving;
    documents.setText(id, 'c');
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(documents.prompt).toMatchObject({ kind: 'close', docId: id });
    documents.answerPrompt('cancel');
    expect(await quitting).toBe(false);
  });

  it('a successful save clears that document\'s stale error bar', async () => {
    files['C:/n/a.md'] = { text: 'a' };
    const id = (await documents.open('C:/n/a.md'))!;
    documents.setText(id, 'b');
    saveError = { kind: 'ReadOnly', message: 'x' };
    await documents.save(id);
    expect(documents.bar).not.toBeNull();
    saveError = null;
    await documents.save(id);
    expect(documents.bar).toBeNull();
  });
});

describe('generated content on save', () => {
  it('asks the editor to bring generated content up to date before the text is read for writing', async () => {
    files['C:/n/t.md'] = { text: 'x' };
    const id = (await documents.open('C:/n/t.md'))!;
    documents.setText(id, 'x edited');
    let asked = '';
    documents.beforeSave = async (docId) => {
      asked = docId;
      await Promise.resolve();
      documents.setText(docId, 'x\nregenerated');
    };
    try {
      expect(await documents.save(id)).toBe(true);
    } finally {
      documents.beforeSave = null;
    }
    expect(asked).toBe(id);
    expect(calls.saves[0]!.text).toBe('x\nregenerated');
  });

  it('saves anyway when that fails', async () => {
    files['C:/n/u.md'] = { text: 'x' };
    const id = (await documents.open('C:/n/u.md'))!;
    documents.setText(id, 'y');
    documents.beforeSave = async () => {
      throw new Error('boom');
    };
    try {
      expect(await documents.save(id)).toBe(true);
    } finally {
      documents.beforeSave = null;
    }
    expect(calls.saves[0]!.text).toBe('y');
  });

  it('does not ask for regeneration when the document is clean, so Save writes it unchanged', async () => {
    files['C:/n/c.md'] = { text: '<!-- toc -->\nstale\n<!-- /toc -->' };
    const id = (await documents.open('C:/n/c.md'))!;
    let asked = false;
    documents.beforeSave = async () => {
      asked = true;
    };
    try {
      expect(await documents.save(id)).toBe(true);
    } finally {
      documents.beforeSave = null;
    }
    expect(asked).toBe(false);
    expect(calls.saves[0]!.text).toBe('<!-- toc -->\nstale\n<!-- /toc -->');
  });
});

describe('final review: save failures that need a way out', () => {
  it('F2: a character the encoding cannot hold explains itself and saves as UTF-8, never losing the text', async () => {
    files['C:/n/legacy.md'] = { text: 'caf\u00e9', encoding: 'windows-1252' };
    const id = (await documents.open('C:/n/legacy.md'))!;
    documents.setText(id, 'caf\u00e9 \u2192 bar');
    saveError = { kind: 'InvalidEncoding', message: 'windows-1252 cannot store \u2192' };
    expect(await documents.save(id)).toBe(false);
    expect(documents.active.text).toBe('caf\u00e9 \u2192 bar');
    expect(documents.isDirty(id)).toBe(true);
    expect(documents.bar).toMatchObject({ tone: 'error', encodingDocId: id });
    expect(documents.bar!.message).toContain('windows-1252');
    expect(documents.bar!.message).toContain('UTF-8');
    saveError = null;
    expect(await documents.saveAsUtf8(id)).toBe(true);
    expect(calls.saves.at(-1)).toMatchObject({ path: 'C:/n/legacy.md', text: 'caf\u00e9 \u2192 bar', encoding: 'utf-8', bom: false });
    expect(documents.active).toMatchObject({ encoding: 'utf-8', savedEncoding: 'utf-8' });
    expect(documents.isDirty(id)).toBe(false);
    expect(documents.bar).toBeNull();
  });

  it('F2: after such a failure Save as writes UTF-8 instead of failing the same way again', async () => {
    files['C:/n/legacy.md'] = { text: 'x', encoding: 'windows-1252' };
    const id = (await documents.open('C:/n/legacy.md'))!;
    documents.setText(id, '\u2713 done');
    saveError = { kind: 'InvalidEncoding', message: 'no' };
    expect(await documents.save(id)).toBe(false);
    saveError = null;
    saveDialogAnswers = ['C:/n/copy.md'];
    expect(await documents.saveAs(id)).toBe(true);
    expect(calls.saves.at(-1)).toMatchObject({ path: 'C:/n/copy.md', encoding: 'utf-8' });
  });

  it('F5: a save that could not put the original back says where the original is', async () => {
    files['C:/n/a.md'] = { text: 'one' };
    const id = (await documents.open('C:/n/a.md'))!;
    documents.setText(id, 'two');
    saveError = { kind: 'OriginalKept', message: 'x', backup: 'C:/n/.a.md.markflow-bak-1f' };
    expect(await documents.save(id)).toBe(false);
    expect(documents.bar!.message).toContain('C:/n/.a.md.markflow-bak-1f');
  });

  it('F10: Save sends the timestamp it loaded and a file changed on disk raises the conflict bar instead of being overwritten', async () => {
    files['C:/n/a.md'] = { text: 'mine before' };
    const id = (await documents.open('C:/n/a.md'))!;
    documents.setText(id, 'mine after');
    files['C:/n/a.md'] = { text: 'theirs' };
    saveErrorOnce = { kind: 'ChangedOnDisk', message: 'changed' };
    expect(await documents.save(id)).toBe(false);
    expect(expectedMtimes).toEqual([1000]);
    expect(calls.saves).toEqual([]);
    expect(documents.bar).toMatchObject({ tone: 'warning', message: 'a.md changed on disk.', conflictDocId: id });
    expect(documents.active.text).toBe('mine after');
    documents.keepMine(id);
    expect(await documents.save(id)).toBe(true);
    expect(calls.saves.at(-1)).toMatchObject({ text: 'mine after' });
  });

  it('F10: a file only touched on disk (same text) is saved over after one fresh look', async () => {
    files['C:/n/a.md'] = { text: 'same' };
    const id = (await documents.open('C:/n/a.md'))!;
    documents.setText(id, 'edited');
    saveErrorOnce = { kind: 'ChangedOnDisk', message: 'changed' };
    expect(await documents.save(id)).toBe(true);
    expect(calls.saves).toEqual([{ path: 'C:/n/a.md', text: 'edited', encoding: 'utf-8', bom: false, eol: 'lf' }]);
    expect(expectedMtimes).toHaveLength(2);
  });

  it('F10: Save as to a new file and Save a copy send no timestamp', async () => {
    const id = documents.active.id;
    documents.setText(id, 'new');
    saveDialogAnswers = ['C:/n/new.md', 'C:/n/copy.md'];
    expect(await documents.saveAs(id)).toBe(true);
    expect(await documents.saveCopy(id)).toBe(true);
    expect(expectedMtimes).toEqual([null, null]);
  });

  it('F9: a document above 5 MB opens with a bar that explains what is turned off', async () => {
    files['C:/n/big.md'] = { text: 'x'.repeat(5_000_001) };
    await documents.open('C:/n/big.md');
    expect(documents.bar).toMatchObject({ tone: 'info' });
    expect(documents.bar!.message).toContain('big.md');
  });
});

describe('openMany', () => {
  it('reads every file at once and keeps the tabs in the order given, the last one active', async () => {
    files = { 'C:/a.md': { text: 'a' }, 'C:/b.md': { text: 'b' }, 'C:/c.md': { text: 'c' } };
    const done = documents.openMany(['C:/a.md', 'C:/gone.md', 'C:/b.md', 'C:/c.md']);
    expect(calls.opens).toEqual(['C:/a.md', 'C:/gone.md', 'C:/b.md', 'C:/c.md']);
    await done;
    expect(documents.list.map((d) => d.name)).toEqual(['a.md', 'b.md', 'c.md']);
    expect(documents.active.name).toBe('c.md');
    expect(documents.bar?.tone).toBe('error');
  });
});

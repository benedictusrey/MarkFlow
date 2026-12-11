import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { documents } from './documents.svelte';

let saves: Array<{ text: string; encoding: string; bom: boolean; eol: string }>;
let reopens: Array<{ path: string; encoding: string }>;
let saveError: { kind: string; message: string } | null;
let gate: Promise<void> | null;
let fileOverride: Record<string, unknown>;
let reopenGate: Promise<void> | null;
let dialogPath: string | null;

const file = { path: 'C:\\n\\a.md', text: 'one\ntwo\n', encoding: 'windows-1252', bom: false, eol: 'crlf', mixedEol: false, lossy: false, mtime: 1 };

beforeEach(() => {
  saves = [];
  reopens = [];
  saveError = null;
  gate = null;
  fileOverride = {};
  reopenGate = null;
  dialogPath = 'C:\\n\\copy.md';
  mockIPC(async (cmd, args) => {
    const a = args as Record<string, any>;
    if (cmd === 'doc_open') return { ...file, ...fileOverride };
    if (cmd === 'dialog_save') return dialogPath;
    if (cmd === 'doc_reopen') {
      reopens.push({ path: a.path, encoding: a.encoding });
      await reopenGate;
      return { ...file, encoding: a.encoding, text: 'caf\u00e9\n', eol: 'lf', bom: a.encoding === 'utf-16le' };
    }
    if (cmd === 'doc_save') {
      await gate;
      if (saveError) throw saveError;
      saves.push({ text: a.text, encoding: a.encoding, bom: a.bom, eol: a.eol });
      return { mtime: 2, size: 1 };
    }
    if (cmd === 'recent_add') return null;
    throw new Error('unexpected ' + cmd);
  });
  documents.reset();
});
afterEach(() => clearMocks());

async function opened() {
  const id = (await documents.open(file.path))!;
  return id;
}

describe('line endings and encoding are part of what is saved', () => {
  it('changing the line ending marks the document edited, and a save writes it and clears the mark', async () => {
    const id = await opened();
    expect(documents.isDirty(id)).toBe(false);
    documents.setEol(id, 'lf');
    expect(documents.active.eol).toBe('lf');
    expect(documents.isDirty(id)).toBe(true);
    expect(documents.saveStatus(id)).toBe('edited');
    expect(await documents.save(id)).toBe(true);
    expect(saves).toEqual([{ text: 'one\ntwo\n', encoding: 'windows-1252', bom: false, eol: 'lf' }]);
    expect(documents.isDirty(id)).toBe(false);
    expect(documents.saveStatus(id)).toBe('saved');
  });

  it('changing it back before saving is no change at all', async () => {
    const id = await opened();
    documents.setEol(id, 'lf');
    documents.setEol(id, 'crlf');
    expect(documents.isDirty(id)).toBe(false);
  });

  it('save with encoding sets the encoding and byte order mark for the next save', async () => {
    const id = await opened();
    documents.setEncoding(id, 'utf-16le', true);
    expect(documents.isDirty(id)).toBe(true);
    await documents.save(id);
    expect(saves[0]).toMatchObject({ encoding: 'utf-16le', bom: true });
    expect(documents.isDirty(id)).toBe(false);
  });
});

describe('reopen with encoding', () => {
  it('reads the file again as the chosen encoding', async () => {
    const id = await opened();
    expect(await documents.reopenWithEncoding(id, 'utf-8')).toBe(true);
    expect(reopens).toEqual([{ path: file.path, encoding: 'utf-8' }]);
    expect(documents.active.text).toBe('caf\u00e9\n');
    expect(documents.active.encoding).toBe('utf-8');
    expect(documents.isDirty(id)).toBe(false);
  });

  it('refuses while there are unsaved changes, with a calm bar, and reads nothing', async () => {
    const id = await opened();
    documents.setText(id, 'edited');
    expect(await documents.reopenWithEncoding(id, 'utf-8')).toBe(false);
    expect(reopens).toEqual([]);
    expect(documents.bar?.tone).toBe('info');
    expect(documents.bar?.message).toMatch(/save or revert/i);
    expect(documents.active.text).toBe('edited');
  });

  it('refuses for a format change too, and for a document that was never saved', async () => {
    const id = await opened();
    documents.setEol(id, 'lf');
    expect(await documents.reopenWithEncoding(id, 'utf-8')).toBe(false);
    const fresh = documents.newUntitled();
    expect(await documents.reopenWithEncoding(fresh, 'utf-8')).toBe(false);
    expect(reopens).toEqual([]);
  });
});

describe('save status', () => {
  it('reports Saving while the write is in flight and Save failed with the reason afterwards', async () => {
    const id = await opened();
    documents.setText(id, 'x');
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    const pending = documents.save(id);
    await Promise.resolve();
    expect(documents.saveStatus(id)).toBe('saving');
    saveError = { kind: 'ReadOnly', message: '' };
    release();
    expect(await pending).toBe(false);
    expect(documents.saveStatus(id)).toBe('failed');
    expect(documents.bar?.tone).toBe('error');
    documents.dismissBar();
    documents.showSaveFailure(id);
    expect(documents.bar?.tone).toBe('error');
    expect(documents.bar?.message).toMatch(/read-only/);
    expect(documents.bar?.docId).toBe(id);
    saveError = null;
    expect(await documents.save(id)).toBe(true);
    expect(documents.saveStatus(id)).toBe('saved');
  });
});

describe('explicit choices', () => {
  it('Save with encoding on a file that cannot be written back exactly still uses the chosen encoding in Save as', async () => {
    fileOverride = { lossy: true };
    const id = await opened();
    documents.setEncoding(id, 'utf-16le', true);
    expect(await documents.save(id)).toBe(true);
    expect(saves).toEqual([{ text: 'one\ntwo\n', encoding: 'utf-16le', bom: true, eol: 'crlf' }]);
    expect(documents.active.path).toBe('C:\\n\\copy.md');
    // Without a choice the copy is plain UTF-8, as before.
    documents.reset();
    saves.length = 0;
    const again = await opened();
    await documents.save(again);
    expect(saves[0]).toMatchObject({ encoding: 'utf-8', bom: false });
  });

  it('a mixed line-ending warning goes away once the user chooses, and after a save', async () => {
    fileOverride = { mixedEol: true };
    const id = await opened();
    expect(documents.active.mixedEol).toBe(true);
    documents.setEol(id, 'lf');
    expect(documents.active.mixedEol).toBe(false);
    documents.reset();
    const other = await opened();
    documents.setText(other, 'x');
    await documents.save(other);
    expect(documents.active.mixedEol).toBe(false);
  });

  it('typing while a reopen is being read keeps the typing and says why the reopen was dropped', async () => {
    const id = await opened();
    let release!: () => void;
    reopenGate = new Promise((r) => (release = r));
    const pending = documents.reopenWithEncoding(id, 'utf-8');
    await Promise.resolve();
    documents.setText(id, 'typed meanwhile');
    release();
    expect(await pending).toBe(false);
    expect(documents.active.text).toBe('typed meanwhile');
    expect(documents.active.encoding).toBe('windows-1252');
    expect(documents.bar?.tone).toBe('info');
    expect(documents.bar?.message).toMatch(/changed while/i);
  });
});

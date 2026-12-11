import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { execute, get } from '../registry';
import { documents } from '../../state/documents.svelte';
import { registerFileCommands } from './file';

let off: () => void;
let saved: string[];

beforeEach(() => {
  saved = [];
  mockIPC((cmd, args) => {
    const a = args as { path?: string };
    if (cmd === 'dialog_save') return 'C:/n/new.md';
    if (cmd === 'doc_save') {
      saved.push(a.path!);
      return { mtime: 1, size: 1 };
    }
    return null;
  });
  documents.reset();
  off = registerFileCommands();
});

afterEach(() => {
  off();
  clearMocks();
});

describe('file commands', () => {
  it('registers the File set with the default shortcuts', () => {
    const keys = (id: string) => get(id)?.keys;
    expect(keys('file.new')).toEqual(['Mod-n']);
    expect(keys('file.open')).toEqual(['Mod-o']);
    expect(keys('file.save')).toEqual(['Mod-s']);
    expect(keys('file.saveAs')).toEqual(['Mod-Shift-s']);
    expect(keys('file.close')).toEqual(['Mod-w']);
    for (const id of ['openFolder', 'saveAll', 'saveCopy', 'revert', 'closeAll', 'exit']) expect(get(`file.${id}`)).toBeDefined();
  });

  it('file.new adds a tab; file.save on untitled saves via Save as', async () => {
    await execute('file.new');
    expect(documents.list).toHaveLength(2);
    documents.setText(documents.active.id, 'x');
    await execute('file.save');
    expect(saved).toEqual(['C:/n/new.md']);
    expect(documents.active.name).toBe('new.md');
  });

  it('file.revert is disabled for an untitled document', async () => {
    expect(await execute('file.revert')).toBe(false);
  });
});

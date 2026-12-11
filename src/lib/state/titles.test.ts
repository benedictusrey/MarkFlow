import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { documents } from './documents.svelte';
import { headingTitle, safeFileName } from './titles';

describe('headingTitle', () => {
  it('takes the first ATX heading, trimmed, without closing hashes', () => {
    expect(headingTitle('intro\n\n##   Project plan  ##\n# later')).toBe('Project plan');
    expect(headingTitle('   # Indented ok')).toBe('Indented ok');
  });
  it('ignores non-headings, empty headings and headings inside fenced code', () => {
    expect(headingTitle('#hashtag\nplain')).toBeNull();
    expect(headingTitle('#\n## \nplain')).toBeNull();
    expect(headingTitle('```\n# not a title\n```\n## Real')).toBe('Real');
    expect(headingTitle('    # four spaces is code')).toBeNull();
    expect(headingTitle('')).toBeNull();
  });
  it('cuts at 40 characters with an ellipsis', () => {
    const long = 'A'.repeat(60);
    const out = headingTitle(`# ${long}`)!;
    expect(out).toHaveLength(40);
    expect(out.endsWith('…')).toBe(true);
    expect(headingTitle(`# ${'B'.repeat(40)}`)).toBe('B'.repeat(40));
  });
});

describe('safeFileName', () => {
  it('removes characters Windows forbids and trailing dots or spaces', () => {
    expect(safeFileName('What: a "day"? <ok>/\\|*')).toBe('What a day ok');
    expect(safeFileName('notes. . ')).toBe('notes');
  });
  it('avoids reserved device names and empty results', () => {
    expect(safeFileName('CON')).toBe('_CON');
    expect(safeFileName('nul.txt')).toBe('_nul.txt');
    expect(safeFileName('???')).toBe('');
  });
});

let saveDialogNames: string[];
beforeEach(() => {
  saveDialogNames = [];
  mockIPC((cmd, args) => {
    const a = args as Record<string, any>;
    if (cmd === 'dialog_save') {
      saveDialogNames.push(a.defaultName);
      return null;
    }
    throw new Error('unexpected command ' + cmd);
  });
  documents.reset();
});
afterEach(() => clearMocks());

describe('untitled document names', () => {
  it('follow the first heading and fall back to Untitled N', () => {
    const a = documents.active.id;
    const b = documents.newUntitled();
    expect(documents.list.map((d) => d.name)).toEqual(['Untitled', 'Untitled 2']);
    documents.setText(a, '# Plan\nbody');
    expect(documents.list[0]!.name).toBe('Plan');
    // The number held by the retitled tab is not handed out again.
    expect(documents.newUntitled()).toBeTruthy();
    expect(documents.list.map((d) => d.name)).toEqual(['Plan', 'Untitled 2', 'Untitled 3']);
    documents.setText(a, 'no heading now');
    expect(documents.list[0]!.name).toBe('Untitled');
    expect(b).toBeTruthy();
  });

  it('Save as proposes the heading as the file name', async () => {
    const id = documents.active.id;
    documents.setText(id, '# Notes: day 1?\n');
    await documents.saveAs(id);
    expect(saveDialogNames).toEqual(['Notes day 1.md']);
  });

  it('Save as without a heading proposes the Untitled name', async () => {
    await documents.saveAs(documents.active.id);
    expect(saveDialogNames).toEqual(['Untitled.md']);
  });
});

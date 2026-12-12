import { clearMocks } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ body: vi.fn() }));
vi.mock('./build', () => ({ buildExportBody: h.body }));

import { mockBackend, type Calls } from '../shell/backstage/testSupport';
import { documents } from '../state/documents.svelte';
import { exportDocument } from './exportDoc';
import { exportPrefs } from './prefs.svelte';

let calls: Calls;
let answer: unknown;
beforeEach(() => {
  documents.reset();
  Object.assign(documents.active, { path: 'C:\\docs\\Notes.md', name: 'Notes.md' });
  documents.setText(documents.active.id, '# Notes\n');
  h.body.mockReset().mockResolvedValue({ html: '<h1>Notes</h1>', title: 'Notes', diagramCss: ['a{b:c}'], plain: 'Notes\n' });
  answer = { status: 'saved', path: 'C:\\docs\\Notes.html' };
  const reply = () => {
    if (answer instanceof Error) throw answer.message;
    return answer;
  };
  calls = mockBackend({ export_html: reply, export_pdf: reply, export_docx: reply });
  Object.assign(exportPrefs, { theme: 'current', keepRemote: false, pageSize: 'A4', margins: 'normal', headerFooter: false });
});
afterEach(() => clearMocks());

describe('exportDocument', () => {
  it('HTML: sends the enhanced HTML, the title, the document path and the theme; then offers Show in folder', async () => {
    expect(await exportDocument('html')).toBe(true);
    const [args] = calls.of('export_html') as Array<{ input: Record<string, unknown>; opts: Record<string, unknown> }>;
    expect(args!.input).toMatchObject({ html: '<h1>Notes</h1>', title: 'Notes', docPath: 'C:\\docs\\Notes.md', diagramCss: ['a{b:c}'] });
    expect((args!.input.theme as { name: string }).name).toBeTruthy();
    expect(args!.opts).toMatchObject({ theme: 'current', keepRemote: false });
    expect(documents.bar?.message).toContain('Notes.html');
    expect(documents.bar?.action).toEqual({ label: 'Show in folder', command: 'export.showInFolder' });
  });

  it('PDF prints the clean look with the page settings; Word sends the Markdown itself', async () => {
    Object.assign(exportPrefs, { pageSize: 'Letter', margins: 'wide', headerFooter: true });
    await exportDocument('pdf');
    const [pdf] = calls.of('export_pdf') as Array<{ opts: Record<string, unknown> }>;
    expect(pdf!.opts).toMatchObject({ theme: 'clean', pageSize: 'Letter', margins: 'wide', headerFooter: true });
    await exportDocument('docx');
    expect(calls.of('export_docx')).toEqual([{ text: '# Notes\n', title: 'Notes', docPath: 'C:\\docs\\Notes.md' }]);
  });

  it('a cancelled dialog says nothing; a refused name or a failure says what happened', async () => {
    answer = { status: 'cancelled' };
    expect(await exportDocument('html')).toBe(false);
    expect(documents.bar).toBeNull();
    answer = new Error('bad-extension');
    expect(await exportDocument('pdf')).toBe(false);
    expect(documents.bar).toMatchObject({ tone: 'error' });
    expect(documents.bar?.message).toContain('.pdf');
    answer = new Error('pdf-timeout');
    await exportDocument('pdf');
    expect(documents.bar?.message).toMatch(/too long/);
    answer = new Error('not-granted');
    await exportDocument('docx');
    expect(documents.bar?.message).toBe("Couldn't export: MarkFlow hasn't been given access to this document's file. Save it with Save as, then export again.");
  });
});

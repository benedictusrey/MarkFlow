import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ render: vi.fn(), save: vi.fn(), write: vi.fn() }));
vi.mock('../../ipc/api', async (orig) => ({
  ...(await orig<typeof import('../../ipc/api')>()),
  renderMarkdown: h.render,
  dialogSave: h.save,
  docSave: h.write,
}));

import { documents } from '../../state/documents.svelte';
import { exportPlainText, htmlToText } from './exportText';

describe('htmlToText', () => {
  it('drops the marks and keeps the words, with a blank line between blocks', () => {
    const html =
      '<h1>Title</h1><p>Hello <strong>bold</strong> and <a href="x">link</a>.</p><ul><li>One</li><li>Two</li></ul><ol><li>A</li><li>B</li></ol>' +
      '<pre><code>a\n b</code></pre><table><thead><tr><th>H1</th><th>H2</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>' +
      '<p>Line<br>two</p><p><img alt="Pic" src="x"></p><blockquote><p>Quoted</p></blockquote><hr><p>End</p>';
    expect(htmlToText(html)).toBe(
      'Title\n\nHello bold and link.\n\n- One\n- Two\n\n1. A\n2. B\n\na\n b\n\nH1\tH2\n1\t2\n\nLine\ntwo\n\nPic\n\nQuoted\n\nEnd\n',
    );
  });

  it('shows task boxes and skips scripts', () => {
    expect(htmlToText('<ul><li><input type="checkbox" checked disabled> Done</li><li><input type="checkbox" disabled> Todo</li></ul><script>x()</script>')).toBe(
      '- [x] Done\n- [ ] Todo\n',
    );
  });
});

describe('exportPlainText', () => {
  beforeEach(() => {
    documents.reset();
    h.render.mockReset().mockResolvedValue({ html: '<h1>Notes</h1><p>Body text</p>', headings: [], hasMath: false, hasMermaid: false, frontMatter: { kind: 'yaml', entries: [['title', 'Notes']], raw: 'title: Notes' } });
    h.save.mockReset().mockResolvedValue('C:\\out\\Notes.txt');
    h.write.mockReset().mockResolvedValue({ mtime: 1, size: 1 });
  });

  it('renders the document, leaves front matter out and writes UTF-8 with LF through the save dialog', async () => {
    documents.setText(documents.active.id, '---\ntitle: Notes\n---\n\n# Notes\n\nBody text\n');
    expect(await exportPlainText()).toBe(true);
    expect(h.save).toHaveBeenCalledWith('Notes.txt', null);
    expect(h.write).toHaveBeenCalledWith('C:\\out\\Notes.txt', 'Notes\n\nBody text\n', 'utf-8', false, 'lf');
    expect(documents.bar?.message).toContain('Notes.txt');
  });

  it("refuses the document's own path, however it is spelled, and writes nothing", async () => {
    Object.assign(documents.active, { path: 'C:\\docs\\Notes.md', name: 'Notes.md' });
    h.save.mockResolvedValueOnce('c:/DOCS/notes.md');
    expect(await exportPlainText()).toBe(false);
    expect(h.write).not.toHaveBeenCalled();
    expect(documents.bar?.tone).toBe('error');
    expect(documents.bar?.message).toContain("isn't overwritten");
  });

  it('does nothing when the dialog is cancelled and says what happened when the write fails', async () => {
    h.save.mockResolvedValueOnce(null);
    expect(await exportPlainText()).toBe(false);
    expect(h.write).not.toHaveBeenCalled();
    h.write.mockRejectedValueOnce({ kind: 'ReadOnly', message: 'The file is read-only.' });
    expect(await exportPlainText()).toBe(false);
    expect(documents.bar?.tone).toBe('error');
  });
});

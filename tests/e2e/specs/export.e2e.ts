import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, $, $$, expect } from '@wdio/globals';
import { launchWith } from '../helpers';

// The save dialog is answered by the debug-only scripted dialog (MARKFLOW_TEST_DIALOG, see src-tauri/src/commands.rs).
const dialogFile = process.env.MARKFLOW_TEST_DIALOG!;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

let dir: string;
let file: string;

const backstage = () => $('[role="dialog"][aria-label="File"]');
async function exportAs(label: RegExp, out: string): Promise<void> {
  fs.writeFileSync(dialogFile, JSON.stringify([[out]]));
  await $('[data-cmd="backstage.open"]').click();
  await backstage().waitForDisplayed();
  await $('nav[aria-label="File pages"] button[data-page="export"]').click();
  const button = await browser.waitUntil(async () => {
    for (const b of await $$('[role="dialog"][aria-label="File"] button.action')) if (label.test(await b.getText())) return b;
    return false;
  });
  await button.click();
  await browser.waitUntil(() => fs.existsSync(out) && fs.statSync(out).size > 0, { timeout: 40000, timeoutMsg: `${out} was not written` });
  await backstage().waitForExist({ reverse: true, timeout: 40000 });
}

describe('Export', () => {
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-e2e-export-'));
    file = path.join(dir, 'report.md');
    fs.writeFileSync(path.join(dir, 'pic.png'), PNG);
    fs.writeFileSync(file, '# Export Title\n\nSome **bold** text and ![pic](pic.png) and ![web](https://example.com/x.png).\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n$x^2$\n');
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('HTML: a standalone page with the image inside it and nothing loaded from the web', async () => {
    await launchWith(file);
    const out = path.join(dir, 'report.html');
    await exportAs(/^HTML/, out);
    const html = fs.readFileSync(out, 'utf8');
    expect(html).toContain('<title>Export Title</title>');
    expect(html).toContain('src="data:image/png;base64,');
    expect(html).toContain('<math');
    expect(/\ssrc="https?:/i.test(html)).toBe(false);
    expect(html).not.toContain('<script');
    await expect($('button=Show in folder')).toBeExisting();
  });

  it('PDF: a real PDF with the title in its metadata, and the hidden window is gone afterwards', async () => {
    const out = path.join(dir, 'report.pdf');
    await exportAs(/^PDF/, out);
    const bytes = fs.readFileSync(out);
    expect(bytes.length).toBeGreaterThan(1000);
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('%PDF');
    const text = bytes.toString('latin1');
    // The document information dictionary: /Title as a literal string or as UTF-16BE hex.
    const utf16 = Buffer.from('\ufeffExport Title', 'utf16le').swap16().toString('hex').toUpperCase();
    const title = /\/Title\s*(\([^)]*\)|<[0-9A-Fa-f]+>)/.exec(text)?.[1] ?? '';
    expect(title === '(Export Title)' || title.toUpperCase() === `<${utf16}>`).toBe(true);
    const handles = await browser.getWindowHandles();
    expect(handles.length).toBe(1);
    const cache = path.join(process.env.MARKFLOW_DATA_DIR!, 'MarkFlow', 'cache');
    expect(fs.existsSync(cache) ? fs.readdirSync(cache).filter((f) => f.startsWith('export-')) : []).toEqual([]);
  });

  it('Word: a .docx file (a zip)', async () => {
    const out = path.join(dir, 'report.docx');
    await exportAs(/^Word/, out);
    expect(fs.readFileSync(out).subarray(0, 2).toString('latin1')).toBe('PK');
  });
});

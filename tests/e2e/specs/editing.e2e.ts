import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $, expect } from '@wdio/globals';
import { docArea, mockClipboard, mockClipboardData, typeInDoc, wipeRecovery } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const application = path.join(root, 'src-tauri', 'target', 'debug', 'markflow.exe');
const dialogFile = process.env.MARKFLOW_TEST_DIALOG!;

let dir: string;
let file: string;

async function chord(...keys: string[]) {
  await browser.keys(keys);
  await browser.releaseActions();
}

/** Restart with an empty file open (or with nothing open when `open` is null). */
async function launch(open: string | null) {
  fs.writeFileSync(dialogFile, JSON.stringify(open ? [[open]] : []));
  wipeRecovery();
  await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
  await docArea().waitForExist();
  if (open) {
    await chord('Control', 'o');
    await expect($('[aria-label="Open documents"] [role="tab"][aria-selected="true"]')).toHaveText(path.basename(open));
  }
}

/** Save with Ctrl+S and read the file back: the real Markdown, marks and all. */
async function saved(): Promise<string> {
  await chord('Control', 's');
  await browser.pause(300);
  return fs.readFileSync(file, 'utf8');
}

/** Dispatch a paste event carrying `data` (and optionally a file) at the editor, as the OS clipboard would. */
async function paste(data: Record<string, string>, image = false) {
  await browser.execute(
    (d, withImage) => {
      const dt = new DataTransfer();
      for (const [type, value] of Object.entries(d)) dt.setData(type, value);
      if (withImage) dt.items.add(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'image.png', { type: 'image/png' }));
      const el = document.querySelector('.cm-content')!;
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    },
    data,
    image,
  );
  await browser.pause(400);
}

describe('Markdown editing', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-edit-'));
    file = path.join(dir, 'edit.md');
    fs.writeFileSync(file, '');
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('Ctrl+B wraps the word and Ctrl+Z restores it', async () => {
    await launch(file);
    await typeInDoc('word');
    await chord('Control', 'b');
    expect(await saved()).toBe('**word**');
    await chord('Control', 'z');
    expect(await saved()).toBe('word');
  });

  it('Enter in a list continues it, and Enter on an empty item ends it', async () => {
    await launch(file);
    await typeInDoc('- one');
    await browser.keys('Enter');
    await browser.keys('two'.split(''));
    expect(await saved()).toBe('- one\n- two');
    await browser.keys('Enter');
    await browser.keys('Enter');
    await browser.keys('after'.split(''));
    expect(await saved()).toBe('- one\n- two\nafter');
  });

  it('Tab moves between table cells and adds a row at the end', async () => {
    await launch(file);
    await typeInDoc('| a | b |\n| - | - |\n| c | d');
    await browser.keys('Tab');
    expect(await saved()).toBe('| a   | b   |\n| --- | --- |\n| c   | d   |\n|     |     |');
  });

  it('pasting HTML inserts Markdown', async () => {
    await launch(file);
    await docArea().click();
    await paste({ 'text/html': '<b>x</b> and <a href="https://a.example/">link</a>', 'text/plain': 'x and link' });
    expect(await saved()).toBe('**x** and [link](https://a.example/)');
  });

  it('Ctrl+V converts clipboard HTML and Ctrl+Shift+V pastes only its text (mocked clipboard, R85)', async () => {
    await launch(file);
    // Rich text on the pretend clipboard, as a browser would copy it. The real clipboard is never read or written.
    await mockClipboard({ 'text/html': '<b>bold</b>', 'text/plain': 'bold' });
    await docArea().click();
    await chord('Control', 'Shift', 'v');
    await browser.pause(400);
    expect(await saved()).toBe('bold');
    await chord('Control', 'v');
    await browser.pause(400);
    expect(await saved()).toBe('bold**bold**');
  });

  it('Ctrl+C and Ctrl+X put the selection on the clipboard, and the ribbon Paste brings it back (mocked, R85)', async () => {
    await launch(file);
    await mockClipboard();
    await typeInDoc('alpha beta');
    await chord('Control', 'a');
    await chord('Control', 'c');
    await browser.waitUntil(async () => (await mockClipboardData())['text/plain'] === 'alpha beta', { timeoutMsg: 'Ctrl+C did not copy' });
    await chord('Control', 'x');
    await browser.waitUntil(async () => (await saved()) === '', { timeoutMsg: 'Ctrl+X did not cut' });
    expect((await mockClipboardData())['text/plain']).toBe('alpha beta');
    await browser.execute(() => {
      (window as unknown as { __mfClip: Record<string, string> }).__mfClip = { 'text/plain': 'from the ribbon' };
    });
    await $('[data-cmd="edit.paste"]').click();
    await browser.waitUntil(async () => (await saved()) === 'from the ribbon', { timeoutMsg: 'the ribbon Paste did not paste' });
  });

  it('pasting an image into an untitled document writes nothing and offers Save as', async () => {
    await launch(null);
    await docArea().click();
    await paste({}, true);
    await expect($('[role="alert"], [role="status"]')).toHaveText(expect.stringContaining('Save the document first so the image has a folder to live in.'));
    await expect($('button=Save as…')).toExist();
  });

  it('pasting an image saves it into assets/ beside the document', async () => {
    await launch(file);
    await docArea().click();
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    );
    await browser.execute((b64) => {
      const bin = atob(b64);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
      document.querySelector('.cm-content')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, png.toString('base64'));
    await browser.pause(600);
    const text = await saved();
    const m = /^!\[\]\((assets\/edit-\d{8}-\d{6}\.png)\)$/.exec(text);
    expect(m).not.toBeNull();
    expect(fs.readFileSync(path.join(dir, m![1]!)).equals(png)).toBe(true);
  });
});

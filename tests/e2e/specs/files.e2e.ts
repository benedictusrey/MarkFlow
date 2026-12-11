import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $, $$, expect } from '@wdio/globals';
import { wipeRecovery } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const application = path.join(root, 'src-tauri', 'target', 'debug', 'markflow.exe');
const fixture = path.join(root, 'tests', 'e2e', 'fixtures', 'notes.md');
const dialogFile = process.env.MARKFLOW_TEST_DIALOG!;
const ORIGINAL = '# Notes\n\nHello from disk.\n';

let dir: string;
let file: string;

const activeTab = () => $('[role="tab"][aria-selected="true"]');
const activeTabItem = () => $('.tab.active');

/** Press a chord, then release every modifier. */
async function chord(...keys: string[]) {
  await browser.keys(keys);
  await browser.releaseActions();
}

/**
 * Restart the app with scripted file-dialog answers (a list of path lists; null cancels), then open
 * `open` through the real Open command. tauri-driver hands `args` to the WebView2 browser rather than to
 * the app's own argv, so a launch argument cannot be tested this way (the second-launch test below
 * covers argv handling through the single-instance plugin).
 */
async function launch(open: string | null, dialogs: Array<string[] | null> = []) {
  fs.writeFileSync(dialogFile, JSON.stringify(open ? [[open], ...dialogs] : dialogs));
  wipeRecovery();
  await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
  await $('textarea[aria-label="Document"]').waitForExist();
  if (open) {
    await chord('Control', 'o');
    await expect(activeTab()).toHaveText(path.basename(open));
  }
}

async function typeText(text: string) {
  const area = await $('textarea[aria-label="Document"]');
  await area.click();
  await area.addValue(text);
}

describe('open, edit, save and close', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-e2e-'));
    file = path.join(dir, 'notes.md');
    fs.copyFileSync(fixture, file);
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('Ctrl+O opens a file into a tab and titles the window after it', async () => {
    await launch(file);
    await expect(activeTab()).toHaveText('notes.md');
    await browser.waitUntil(async () => (await browser.getTitle()) === 'notes.md — MarkFlow');
    expect(await $('textarea[aria-label="Document"]').getValue()).toContain('Hello from disk.');
    expect(await $$('[role="tab"]')).toHaveLength(1);
  });

  it('a second launch with a file argument opens it in the running window', async () => {
    await launch(null);
    const other = path.join(dir, 'other.md');
    fs.writeFileSync(other, '# Other\n');
    spawn(application, [other], { stdio: 'ignore', detached: true }).unref();
    await expect(activeTab()).toHaveText('other.md');
    expect(await $$('[role="tab"]')).toHaveLength(1);
  });

  it('Ctrl+S writes the file and clears the unsaved dot', async () => {
    await launch(file);
    await typeText('More text.');
    await expect(activeTabItem()).toHaveAttribute('data-dirty', 'true');
    await chord('Control', 's');
    await browser.waitUntil(() => fs.readFileSync(file, 'utf8').includes('More text.'), { timeoutMsg: 'file on disk was not updated' });
    await expect(activeTabItem()).toHaveAttribute('data-dirty', 'false');
  });

  it('Ctrl+Shift+S writes the new path and retitles the tab and window', async () => {
    const copy = path.join(dir, 'renamed.md');
    await launch(file, [[copy]]);
    await typeText('Extra.');
    await chord('Control', 'Shift', 's');
    await browser.waitUntil(() => fs.existsSync(copy), { timeoutMsg: 'Save as did not write the new file' });
    expect(fs.readFileSync(copy, 'utf8')).toContain('Extra.');
    expect(fs.readFileSync(file, 'utf8')).toBe(ORIGINAL);
    await expect(activeTab()).toHaveText('renamed.md');
    await browser.waitUntil(async () => (await browser.getTitle()) === 'renamed.md — MarkFlow');
  });

  it("closing a dirty tab asks first: Cancel keeps it, Don't save closes it", async () => {
    await launch(file);
    await typeText('Unsaved.');
    await $('[aria-label="Close notes.md"]').click();

    const dialog = await $('[role="dialog"]');
    await expect(dialog).toBeDisplayed();
    await expect(dialog).toHaveText(expect.stringContaining('Save changes to notes.md?'));
    await $('button=Cancel').click();
    await expect($('[role="dialog"]')).not.toExist();
    await expect(activeTab()).toHaveText(expect.stringContaining('notes.md'));

    await $('[aria-label="Close notes.md"]').click();
    await $("button=Don't save").click();
    await expect($('[role="dialog"]')).not.toExist();
    await expect(activeTab()).toHaveText('Untitled');
    expect(fs.readFileSync(file, 'utf8')).toBe(ORIGINAL);
  });
});

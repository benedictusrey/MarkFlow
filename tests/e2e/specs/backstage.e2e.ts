import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $, expect } from '@wdio/globals';
import { chord, launchWith, osClipboardWorks, typeInDoc } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const fixture = path.join(root, 'tests', 'e2e', 'fixtures', 'notes.md');
const conf = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')) as { version: string };
const dialogFile = process.env.MARKFLOW_TEST_DIALOG!;

let dir: string;
let file: string;

const backstage = () => $('[role="dialog"][aria-label="File"]');
const openBackstage = async () => {
  await $('[data-cmd="backstage.open"]').click();
  await backstage().waitForDisplayed();
};
const goTo = (page: string) => $(`nav[aria-label="File pages"] button[data-page="${page}"]`).click();

describe('File backstage', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-e2e-bs-'));
    file = path.join(dir, 'notes.md');
    fs.copyFileSync(fixture, file);
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('File opens it, Esc closes it and the focus goes back to the editor', async () => {
    await launchWith(file);
    await openBackstage();
    await expect($('h2=New')).toBeDisplayed();
    await browser.keys('Escape');
    await backstage().waitForExist({ reverse: true });
    expect(await browser.execute(() => document.activeElement?.classList.contains('cm-content') ?? false)).toBe(true);
  });

  it('File, Save, Save as writes the new file and returns to the document', async () => {
    await launchWith(file);
    await typeInDoc('Extra.');
    const copy = path.join(dir, 'saved-from-backstage.md');
    fs.writeFileSync(dialogFile, JSON.stringify([[copy]]));
    await openBackstage();
    await goTo('save');
    await $('button*=Save as…').click();
    await browser.waitUntil(() => fs.existsSync(copy), { timeoutMsg: 'Save as did not write the new file' });
    expect(fs.readFileSync(copy, 'utf8')).toContain('Extra.');
    await backstage().waitForExist({ reverse: true });
    await expect($('[aria-label="Open documents"] [role="tab"][aria-selected="true"]')).toHaveText('saved-from-backstage.md');
  });

  it('Open lists the last opened file first, and pinning an older one moves it to the top', async () => {
    // Names no earlier run used: the recent list outlives a run.
    const stamp = Date.now();
    const older = path.join(dir, `older-${stamp}.md`);
    const newer = path.join(dir, `newer-${stamp}.md`);
    fs.copyFileSync(fixture, older);
    fs.writeFileSync(newer, '# Newer\n');
    await launchWith(older);
    fs.writeFileSync(dialogFile, JSON.stringify([[newer]]));
    await chord('Control', 'o');
    await expect($('[aria-label="Open documents"] [role="tab"][aria-selected="true"]')).toHaveText(path.basename(newer));
    await browser.pause(300);

    await openBackstage();
    await goTo('open');
    const names = () =>
      browser.execute(() => [...document.querySelectorAll('ul[aria-label="Recent files"] li .name')].map((n) => n.firstChild?.textContent?.trim() ?? ''));
    await browser.waitUntil(async () => (await names()).length >= 2);
    expect((await names()).slice(0, 2)).toEqual([path.basename(newer), path.basename(older)]);

    await $(`[aria-label="Pin ${path.basename(older)} to the top"]`).click();
    await browser.waitUntil(async () => (await names())[0] === path.basename(older));
    expect((await names())[1]).toBe(path.basename(newer));
    // Leave the list as it was found.
    await $(`[aria-label="Unpin ${path.basename(older)}"]`).click();
    await browser.waitUntil(async () => (await names())[0] === path.basename(newer));
  });

  it('About shows the version from tauri.conf.json, and Copy diagnostics puts the text on the clipboard', async function () {
    if (!osClipboardWorks()) {
      console.log('skipped: this session cannot use the Windows clipboard');
      return this.skip();
    }
    await launchWith(file);
    await openBackstage();
    await goTo('about');
    await expect($('[data-about="version"]')).toHaveText(conf.version);
    await $('button*=Copy diagnostics').click();
    await expect($('[role="status"]*=Copied')).toBeDisplayed();
    const text = await browser.execute(async () => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string) => Promise<unknown> } }).__TAURI_INTERNALS__;
      const got = (await internals.invoke('plugin:clipboard-manager|read_text')) as { plainText?: { text?: string }; text?: string } | string;
      return typeof got === 'string' ? got : (got.plainText?.text ?? got.text ?? '');
    });
    expect(text).toContain(`MarkFlow ${conf.version} (stable, build `);
    expect(text).toContain('WebView2 ');
    expect(text).not.toContain(dir);
  });
});

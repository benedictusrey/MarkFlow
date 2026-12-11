import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, $, expect } from '@wdio/globals';
import { chord, launchWith, waitForAny } from '../helpers';

const F8 = '\uE038';
const lines = (): Promise<string[]> => browser.execute(() => [...document.querySelectorAll('.cm-line')].map((l) => l.textContent ?? ''));
const position = (): Promise<string> => browser.execute(() => document.querySelector('.status .item')?.textContent?.trim() ?? '');

describe('suggestions and quick fixes', () => {
  let dir: string;
  let file: string;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-e2e-suggest-'));
    file = path.join(dir, 'trailing.md');
    fs.writeFileSync(file, '# Notes\n\nA plain first paragraph.\n\nThis line ends with spaces   \n\nThe last paragraph.\n');
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('marks trailing spaces after a pause; F8 reaches them; Ctrl+. then Enter fixes them; Ctrl+Z restores them', async () => {
    const before = fs.readFileSync(file);
    await launchWith(file);
    // The underline comes after the pause, without anything being typed.
    await waitForAny('.cm-content .mf-diag-hygiene');
    await expect($('.mf-diag-gutter')).toExist();

    // F8 walks to it and moves the caret there; nothing opens by itself.
    await $('.cm-content').click();
    await chord('Control', 'Home');
    await browser.keys([F8]);
    await browser.waitUntil(async () => (await position()) === 'Ln 5, Col 27');
    await expect($('[role="menu"]')).not.toExist();

    // The lightbulb shows once the caret has rested on it.
    await waitForAny('.mf-gutter-bulb');

    // Ctrl+. opens the menu with the first fix focused.
    await chord('Control', '.');
    const menu = $('[role="menu"][aria-label="Quick fixes"]');
    await menu.waitForDisplayed();
    await browser.keys('Enter');
    await menu.waitForExist({ reverse: true });
    await browser.waitUntil(async () => (await lines()).includes('This line ends with spaces'));
    expect((await lines()).some((l) => /\s$/.test(l))).toBe(false);

    // One undo step brings them back.
    await chord('Control', 'z');
    await browser.waitUntil(async () => (await lines()).includes('This line ends with spaces   '));

    // The file on disk was not touched by any of it.
    expect(fs.readFileSync(file).equals(before)).toBe(true);
  });
});

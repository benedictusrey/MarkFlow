import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $, $$, expect } from '@wdio/globals';
import { chord, docArea, docText, wipeRecovery } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const application = path.join(root, 'src-tauri', 'target', 'debug', 'markflow.exe');
const dialogFile = process.env.MARKFLOW_TEST_DIALOG!;

let dir: string;
const activeTab = () => $('[aria-label="Open documents"] [role="tab"][aria-selected="true"]');

async function launch(): Promise<void> {
  wipeRecovery();
  fs.writeFileSync(dialogFile, JSON.stringify([[dir]]));
  await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
  await docArea().waitForExist();
}

/** Ctrl+Shift+P, type, Enter. */
async function runCommand(query: string): Promise<void> {
  await chord('Control', 'Shift', 'p');
  const box = $('[role="combobox"]');
  await box.waitForDisplayed();
  await box.setValue(query);
  await browser.keys('Enter');
  await box.waitForExist({ reverse: true });
}

describe('Explorer, quick open and the command palette', () => {
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-e2e-ws-'));
    fs.mkdirSync(path.join(dir, 'notes'));
    fs.mkdirSync(path.join(dir, 'build'));
    fs.writeFileSync(path.join(dir, '.gitignore'), 'build/\n');
    fs.writeFileSync(path.join(dir, 'readme.md'), '# Readme\n\nWelcome here.\n');
    fs.writeFileSync(path.join(dir, 'notes', 'meeting-minutes.md'), '# Meeting\n\n## Agenda\n\nitems\n\n## Notes\n\nneedle in a haystack\n');
    fs.writeFileSync(path.join(dir, 'build', 'out.md'), 'needle ignored\n');
  });
  after(async () => {
    // Leave the sidebar as the next spec expects it.
    if (await $('aside[aria-label="Sidebar"]').isExisting()) await chord('Control', 'Shift', 'e');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('opens a folder from the palette and the Explorer lists it, hiding ignored folders', async () => {
    await launch();
    await runCommand('open folder');
    const tree = $('[role="tree"]');
    await tree.waitForDisplayed();
    await browser.waitUntil(async () => (await $$('[role="treeitem"]')).length === 2);
    const labels = await $$('[role="treeitem"] .label').map((e) => e.getText());
    expect(labels).toEqual(['notes', 'readme.md']);
    // A folder lists its children when it is opened.
    await $('[role="treeitem"][aria-expanded="false"]').click();
    await browser.waitUntil(async () => (await $$('[role="treeitem"]')).length === 3);
  });

  it('Ctrl+Shift+E takes the keys into the tree: ArrowDown and Enter open a file without a click', async () => {
    // Close the panel, then ask for it again: the lazily loaded Explorer mounts after the request was made.
    await chord('Control', 'Shift', 'e');
    await $('aside[aria-label="Sidebar"]').waitForExist({ reverse: true });
    await chord('Control', 'Shift', 'e');
    await $('[role="tree"]').waitForDisplayed();
    await browser.waitUntil(() => browser.execute(() => document.activeElement?.getAttribute('role') === 'treeitem'));
    await browser.keys('Home');
    await browser.keys('ArrowDown');
    await browser.keys('Enter');
    await expect(activeTab()).toHaveText('meeting-minutes.md');
  });

  it('Ctrl+P opens a file by a fuzzy name', async () => {
    await chord('Control', 'p');
    const box = $('[role="combobox"]');
    await box.waitForDisplayed();
    await box.setValue('mtg min');
    await browser.waitUntil(async () => (await $$('[role="option"]')).length > 0);
    expect(await $$('[role="option"]')[0]!.getText()).toContain('meeting-minutes.md');
    await browser.keys('Enter');
    await expect(activeTab()).toHaveText('meeting-minutes.md');
    await browser.waitUntil(async () => (await docText()).includes('Agenda'));
    // The keys are back in the writing.
    expect(await browser.execute(() => document.activeElement?.classList.contains('cm-content') ?? false)).toBe(true);
  });

  it('Ctrl+Shift+P runs a command by its fuzzy name', async () => {
    await runCommand('line num');
    await $('.cm-lineNumbers').waitForExist();
    await runCommand('line num');
    await $('.cm-lineNumbers').waitForExist({ reverse: true });
  });

  it('the Outline lists the headings and a click jumps to one', async () => {
    await chord('Control', 'Shift', 'o');
    const items = $$('nav[aria-label="Outline of this document"] button.item');
    await browser.waitUntil(async () => (await items).length === 3);
    await (await items)[2]!.click();
    await expect($('.status button:first-child')).toHaveText('Ln 7, Col 1');
  });

  it('Folder search finds text, skips ignored files and opens the file at the line', async () => {
    await chord('Control', 'Shift', 'f');
    const box = $('input[role="searchbox"]');
    await box.waitForDisplayed();
    await box.setValue('needle');
    await browser.keys('Enter');
    await browser.waitUntil(async () => (await $$('.search .result')).length > 0);
    expect(await $$('.search .result')).toHaveLength(1);
    expect(await $('.search section h3').getText()).toContain('meeting-minutes.md');
    await $('.search .result').click();
    await expect($('.status button:first-child')).toHaveText('Ln 9, Col 1');
  });

  it('F2 renames in the Explorer and the open tab follows', async () => {
    await chord('Control', 'Shift', 'e');
    const row = $('[role="treeitem"][data-path$="meeting-minutes.md"]');
    await row.waitForDisplayed();
    await row.click();
    await browser.waitUntil(() => browser.execute(() => document.activeElement?.getAttribute('role') === 'treeitem'));
    await browser.keys('\uE032');
    const input = $('input[aria-label="New name"]');
    await input.waitForDisplayed();
    await input.setValue('minutes.md');
    await browser.keys('Enter');
    await expect(activeTab()).toHaveText('minutes.md');
    expect(fs.existsSync(path.join(dir, 'notes', 'minutes.md'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'notes', 'meeting-minutes.md'))).toBe(false);
  });
});

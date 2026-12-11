import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $, expect } from '@wdio/globals';
import { wipeRecovery } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const application = path.join(root, 'src-tauri', 'target', 'debug', 'markflow.exe');
const fixture = path.join(root, 'tests', 'e2e', 'fixtures', 'notes.md');
const dialogFile = process.env.MARKFLOW_TEST_DIALOG!;

let dir: string;
let file: string;

const area = () => $('textarea[aria-label="Document"]');

async function launchWith(open: string) {
  fs.writeFileSync(dialogFile, JSON.stringify([[open]]));
  wipeRecovery();
  await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
  await area().waitForExist();
  await browser.keys(['Control', 'o']);
  await browser.releaseActions();
  await expect($('[role="tab"][aria-selected="true"]')).toHaveText(path.basename(open));
}

describe('changes made to an open file by another program', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-ext-'));
    file = path.join(dir, 'notes.md');
    fs.copyFileSync(fixture, file);
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a clean document reloads and says so', async () => {
    await launchWith(file);
    fs.writeFileSync(file, '# Rewritten elsewhere\n\nNew body.\n');
    await browser.waitUntil(async () => (await area().getValue()).includes('Rewritten elsewhere'), { timeoutMsg: 'the textarea never showed the new content' });
    await expect($('[role="status"]')).toHaveText(expect.stringContaining('Reloaded notes.md from disk'));
    await expect($('.tab.active')).toHaveAttribute('data-dirty', 'false');
  });

  it('a document with unsaved edits shows the conflict bar; Keep mine keeps the text', async () => {
    await launchWith(file);
    await area().click();
    await area().addValue('my edit ');
    fs.writeFileSync(file, 'someone else wrote this\n');
    const bar = await $('[role="alert"]');
    await bar.waitForExist({ timeoutMsg: 'no conflict bar' });
    await expect(bar).toHaveText(expect.stringContaining('notes.md changed on disk.'));
    for (const label of ['Keep mine', 'Load from disk', 'Compare']) await expect(bar.$(`button=${label}`)).toExist();
    expect(await area().getValue()).toContain('my edit');
    await bar.$('button=Keep mine').click();
    await expect($('[role="alert"]')).not.toExist();
    expect(await area().getValue()).toContain('my edit');
    await expect($('.tab.active')).toHaveAttribute('data-dirty', 'true');
  });

  it('Compare shows the differences and Load from disk replaces the text', async () => {
    await launchWith(file);
    await area().click();
    await area().addValue('my edit ');
    fs.writeFileSync(file, 'someone else wrote this\n');
    const bar = await $('[role="alert"]');
    await bar.waitForExist();
    await bar.$('button=Compare').click();
    const dialog = await $('[role="dialog"]');
    await expect(dialog).toHaveText(expect.stringContaining('Compare notes.md'));
    await expect(dialog).toHaveText(expect.stringContaining('someone else wrote this'));
    await dialog.$('button=Load from disk').click();
    await expect($('[role="dialog"]')).not.toExist();
    await browser.waitUntil(async () => (await area().getValue()) === 'someone else wrote this\n');
    await expect($('.tab.active')).toHaveAttribute('data-dirty', 'false');
  });

  it('a deleted file stays open as an unsaved document and saving recreates it', async () => {
    await launchWith(file);
    fs.rmSync(file);
    await expect($('[role="alert"]')).toHaveText(expect.stringContaining('notes.md was deleted or moved. It stays open; saving will recreate it.'));
    await expect($('.tab.active')).toHaveAttribute('data-dirty', 'true');
    await browser.keys(['Control', 's']);
    await browser.releaseActions();
    await browser.waitUntil(() => fs.existsSync(file), { timeoutMsg: 'saving did not recreate the file' });
    await expect($('.tab.active')).toHaveAttribute('data-dirty', 'false');
  });
});

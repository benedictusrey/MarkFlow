import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $, expect } from '@wdio/globals';
import { dataDir, wipeRecovery } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const application = path.join(root, 'src-tauri', 'target', 'debug', 'markflow.exe');
const area = () => $('textarea[aria-label="Document"]');

describe('hot exit', () => {
  it('unsaved untitled text survives the process being killed', async () => {
    wipeRecovery();
    await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
    await area().waitForExist();
    await area().click();
    await area().addValue('# Field notes\n\nNot saved anywhere.');
    await expect($('[role="tab"][aria-selected="true"]')).toHaveText(expect.stringContaining('Field notes'));
    // Snapshots are written after 5 s without edits.
    await browser.pause(5800);
    expect(fs.existsSync(path.join(dataDir(), 'recovery', 'session.json'))).toBe(true);

    // Not a graceful close: the process is killed outright.
    execSync('taskkill /F /IM markflow.exe', { stdio: 'ignore' });
    await browser.pause(500);

    await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
    await area().waitForExist();
    await browser.waitUntil(async () => (await area().getValue()).includes('Not saved anywhere.'), { timeoutMsg: 'the text was not restored' });
    await expect($('[role="status"]')).toHaveText(expect.stringContaining('Recovered 1 unsaved document from your last session.'));
    await expect($('[role="tab"][aria-selected="true"]')).toHaveText(expect.stringContaining('Field notes'));
    await expect($('.tab.active')).toHaveAttribute('data-dirty', 'true');
  });

  after(() => wipeRecovery());
});

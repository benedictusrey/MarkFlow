import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $, expect } from '@wdio/globals';
import { dataDir, docArea, docText, typeInDoc, wipeRecovery } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const application = path.join(root, 'src-tauri', 'target', 'debug', 'markflow.exe');

describe('hot exit', () => {
  it('unsaved untitled text survives the process being killed', async () => {
    wipeRecovery();
    await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
    await docArea().waitForExist();
    await typeInDoc('# Field notes\n\nNot saved anywhere.');
    await expect($('[aria-label="Open documents"] [role="tab"][aria-selected="true"]')).toHaveText(expect.stringContaining('Field notes'));
    // Snapshots are written after 5 s without edits.
    await browser.pause(5800);
    expect(fs.existsSync(path.join(dataDir(), 'recovery', 'session.json'))).toBe(true);

    // Not a graceful close: the process is killed outright.
    // Only the debug exe under test: a MarkFlow the person at this computer has open must not be touched.
    execSync(`powershell -NoProfile -Command "Get-Process markflow | Where-Object Path -eq '${application}' | Stop-Process -Force"`, { stdio: 'ignore' });
    await browser.pause(500);

    await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
    await docArea().waitForExist();
    await browser.waitUntil(async () => (await docText()).includes('Not saved anywhere.'), { timeoutMsg: 'the text was not restored' });
    await expect($('[role="status"]')).toHaveText(expect.stringContaining('Recovered 1 unsaved document from your last session.'));
    await expect($('[aria-label="Open documents"] [role="tab"][aria-selected="true"]')).toHaveText(expect.stringContaining('Field notes'));
    await expect($('.tab.active')).toHaveAttribute('data-dirty', 'true');
  });

  after(() => wipeRecovery());
});

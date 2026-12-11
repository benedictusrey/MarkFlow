import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $, expect } from '@wdio/globals';
import { collect, format, installProbe, makeFixture } from '../../../scripts/bench-typing';
import { docArea, wipeRecovery } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const application = path.join(root, 'src-tauri', 'target', 'debug', 'markflow.exe');
const dialogFile = process.env.MARKFLOW_TEST_DIALOG!;
const BUDGET_MS = 8;
const KEYSTROKES = 200;

async function measure(): Promise<void> {
  // Warm up the JIT and the layout caches, then measure.
  await browser.keys('warm up the typing path '.split(''));
  await browser.pause(200);
  await installProbe(browser);
  const text = 'Typing at the top of a long note, with *emphasis* and **strong** words in it. '.repeat(3).slice(0, KEYSTROKES);
  for (const ch of text) {
    await browser.keys(ch);
    await browser.pause(15);
  }
  await browser.pause(200);
  const stats = await collect(browser);
  console.log(format(stats));
  expect(stats.samples).toBeGreaterThan(KEYSTROKES * 0.9);
  expect(stats.p95).toBeLessThanOrEqual(BUDGET_MS);
}

describe('typing latency on a 100 KB document', () => {
  let dir: string;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-typing-'));
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it(`keeps keystroke to paint within ${BUDGET_MS} ms at p95`, async () => {
    const file = path.join(dir, 'big.md');
    fs.writeFileSync(file, makeFixture(100_000));
    expect(fs.statSync(file).size).toBeGreaterThan(95_000);
    fs.writeFileSync(dialogFile, JSON.stringify([[file]]));
    wipeRecovery();
    await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
    await docArea().waitForExist();
    await browser.keys(['Control', 'o']);
    await browser.releaseActions();
    await expect($('[aria-label="Open documents"] [role="tab"][aria-selected="true"]')).toHaveText('big.md');
    await docArea().click();
    await browser.keys(['Control', 'Home']);
    await browser.releaseActions();
    await browser.pause(500);

    await measure();
  });

  it(`keeps it within ${BUDGET_MS} ms at p95 with the Outline open beside the text`, async () => {
    await browser.keys(['Control', 'Shift', 'o']);
    await browser.releaseActions();
    await $('nav[aria-label="Outline of this document"]').waitForDisplayed();
    await docArea().click();
    await browser.keys(['Control', 'Home']);
    await browser.releaseActions();
    await browser.pause(500);
    await measure();
    // Leave the sidebar shut for the specs after this one.
    await browser.keys(['Control', 'Shift', 'o']);
    await browser.releaseActions();
  });
});

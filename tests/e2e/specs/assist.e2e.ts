import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { $, browser, expect } from '@wdio/globals';
import { dataDir, launchWith } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const fixture = path.join(root, 'tests', 'e2e', 'fixtures', 'notes.md');

// The AI cannot be mocked here (the real backend answers), and no key is ever used: with no provider set up an Assist
// action shows the setup card and sends nothing, and Never send is a checked toggle that is kept for the file.
describe('Assist', () => {
  let dir: string;
  let file: string;
  const forgetSettings = () => fs.rmSync(path.join(dataDir(), 'settings.json'), { force: true });
  beforeEach(() => {
    forgetSettings();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-e2e-assist-'));
    file = path.join(dir, 'notes.md');
    fs.copyFileSync(fixture, file);
  });
  afterEach(() => {
    forgetSettings();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const barSays = (text: string) =>
    browser.waitUntil(async () => (await browser.execute(() => document.querySelector('.bar .message')?.textContent ?? '')) === text, { timeoutMsg: `the bar never said: ${text}` });

  const openAssist = async () => {
    await $('.ribbon [role="tablist"]').$('button=Assist').click();
    await $('[data-cmd="assist.improve"]').waitForDisplayed();
  };

  it('shows the setup card when no provider is set up, and sends nothing', async () => {
    await launchWith(file);
    await $('.cm-content').click();
    await openAssist();
    await $('[data-cmd="assist.improve"]').click();
    await barSays('Set up an AI provider to use Assist.');
    await expect($('button=Open settings')).toBeDisplayed();
    // No result card was opened.
    await expect($('[aria-label="AI result"]')).not.toExist();
  });

  it('has Never send to AI as a checked toggle in the Provider group, kept for the document', async () => {
    await launchWith(file);
    await openAssist();
    const toggle = $('[data-cmd="assist.neverSend"]');
    await toggle.waitForDisplayed();
    expect(await toggle.getAttribute('aria-pressed')).toBe('false');
    await toggle.click();
    await browser.waitUntil(async () => (await toggle.getAttribute('aria-pressed')) === 'true');
    // With it on an action says so instead of asking.
    await $('.cm-content').click();
    await $('[data-cmd="assist.improve"]').click();
    await barSays('This document is set to never send text to AI.');
    // It is kept for the file: a restart finds it still on.
    await launchWith(file);
    await openAssist();
    await browser.waitUntil(async () => (await $('[data-cmd="assist.neverSend"]').getAttribute('aria-pressed')) === 'true', { timeout: 10000 });
    await $('[data-cmd="assist.neverSend"]').click();
    await browser.waitUntil(async () => (await $('[data-cmd="assist.neverSend"]').getAttribute('aria-pressed')) === 'false');
  });
});

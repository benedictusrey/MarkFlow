import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { $, expect } from '@wdio/globals';
import { dataDir, launchWith } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const fixture = path.join(root, 'tests', 'e2e', 'fixtures', 'notes.md');

let dir: string;
let file: string;

// No network and no key: an Ollama profile needs neither, and nothing here is sent anywhere.
describe('AI providers', () => {
  // The data folder outlives a run, so the profile this spec adds is removed with the settings file.
  const forgetSettings = () => fs.rmSync(path.join(dataDir(), 'settings.json'), { force: true });
  beforeEach(() => {
    forgetSettings();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-e2e-ai-'));
    file = path.join(dir, 'notes.md');
    fs.copyFileSync(fixture, file);
  });
  afterEach(() => {
    forgetSettings();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('Manage providers opens the AI providers page, where an Ollama profile can be added and saved', async () => {
    await launchWith(file);
    await $('[data-cmd="backstage.open"]').click();
    await $('[role="dialog"][aria-label="File"]').waitForDisplayed();
    await $('nav[aria-label="File pages"] button[data-page="preferences"]').click();
    await $('ul[aria-label="Preferences sections"]').$('button=AI providers').click();
    await expect($('h3=AI providers')).toBeDisplayed();
    await expect($('p=No providers yet. Add one below.')).toBeDisplayed();

    await $('//label[span="Start from"]//select').selectByVisibleText('Ollama (local)');
    await $('button=Add').click();
    await $('label=Base URL').waitForDisplayed();
    const url = $('#' + (await $('label=Base URL').getAttribute('for')));
    expect(await url.getValue()).toBe('http://localhost:11434/v1');
    await $('#' + (await $('label=Model').getAttribute('for'))).setValue('llama3.2');
    await $('button=Save provider').click();
    await expect($('p=Saved.')).toBeDisplayed();
    await expect($('span*=Ollama (local) · llama3.2')).toBeDisplayed();
  });
});

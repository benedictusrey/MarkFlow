// Real screenshots of the running app for the README and the hero banners, written to docs/screenshot/.
// Not part of `npm run e2e` (it lives outside specs/). Run it with:
//   npm run e2e -- --spec tests/e2e/screenshots/readme-shots.e2e.ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $ } from '@wdio/globals';
import { chord, dataDir, launchWith, waitForAny } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const out = path.join(root, 'docs', 'screenshot');
const fixture = path.join(root, 'tests', 'e2e', 'fixtures', 'showcase.md');

let dir: string;
let file: string;

const shot = (name: string) => browser.saveScreenshot(path.join(out, `${name}.png`));
const settle = (ms = 600) => browser.pause(ms);

async function ribbonTab(name: string): Promise<void> {
  await browser.execute((n) => {
    [...document.querySelectorAll<HTMLElement>('.ribbon [role="tab"]')].find((e) => e.textContent?.trim() === n)?.click();
  }, name);
  await settle(300);
}

async function theme(id: string): Promise<void> {
  await ribbonTab('View');
  await $('.ribbon [data-cmd="view.themes"]').click();
  await waitForAny(`[role="radio"][data-theme="${id}"]`);
  await $(`[role="radio"][data-theme="${id}"]`).click();
  await browser.waitUntil(() => browser.execute((want) => document.documentElement.dataset.theme === want, id));
  await browser.keys('Escape');
  // Picking a theme stops following the system theme and says so in a bar; the screenshots leave it out.
  await browser.execute(() => {
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Dismiss')?.click();
  });
  await ribbonTab('Home');
}

async function previewReady(): Promise<void> {
  await waitForAny('.mf-preview h1');
  // Mermaid and KaTeX load lazily; wait until both have drawn.
  await waitForAny('.mf-preview svg', 15000);
  await waitForAny('.mf-preview .katex', 15000);
  // Start each reading view at the top of the page.
  await browser.execute(() => {
    for (let el = document.querySelector('.mf-preview'); el; el = el.parentElement) el.scrollTop = 0;
  });
  await settle(800);
}

describe('README screenshots', () => {
  before(async () => {
    fs.mkdirSync(out, { recursive: true });
    fs.rmSync(path.join(dataDir(), 'settings.json'), { force: true });
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-shots-'));
    file = path.join(dir, 'Field notes.md');
    fs.copyFileSync(fixture, file);
    await launchWith(file);
    await browser.setWindowSize(1440, 900);
    await settle(1000);
  });
  after(() => {
    fs.rmSync(path.join(dataDir(), 'settings.json'), { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('01: writing in Markdown, Dusk', async () => {
    await $('.cm-content[aria-label="Document"]').click();
    await chord('Control', 'Home');
    await settle();
    await shot('01-editor-dusk');
  });

  it('02: reading in Preview, Dusk', async () => {
    await chord('Control', 'e');
    await previewReady();
    await shot('02-preview-dusk');
    await chord('Control', 'e');
  });

  it('03: split view, Dawn', async () => {
    await theme('dawn');
    await chord('Control', '\\');
    await previewReady();
    await shot('03-split-dawn');
    await chord('Control', '\\');
  });

  it('04: Insert ribbon, Linen', async () => {
    await theme('linen');
    await ribbonTab('Insert');
    await settle();
    await shot('04-ribbon-insert-linen');
    await ribbonTab('Home');
  });

  it('05: Theme Studio', async () => {
    await theme('dusk');
    await ribbonTab('View');
    await $('.ribbon [data-cmd="view.themeStudio"]').click();
    await $('[role="dialog"][aria-labelledby="theme-studio-title"]').waitForDisplayed();
    await waitForAny('[data-studio-preview]');
    await settle();
    await shot('05-theme-studio');
    await browser.keys('Escape');
    await ribbonTab('Home');
  });

  it('06: command palette', async () => {
    await chord('Control', 'Shift', 'p');
    const box = $('[role="combobox"]');
    await box.waitForDisplayed();
    await box.setValue('heading');
    await settle();
    await shot('06-command-palette');
    await browser.keys('Escape');
  });

  it('07: About', async () => {
    await $('[data-cmd="backstage.open"]').click();
    await $('[role="dialog"][aria-label="File"]').waitForDisplayed();
    await $('nav[aria-label="File pages"] button[data-page="about"]').click();
    await $('[data-about="author"]').waitForDisplayed();
    await settle();
    await shot('07-about');
    await browser.keys('Escape');
  });
});

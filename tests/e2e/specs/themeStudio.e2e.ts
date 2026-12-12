import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, $, expect } from '@wdio/globals';
import { dataDir, launchWith, waitForAny } from '../helpers';

const dialogFile = process.env.MARKFLOW_TEST_DIALOG!;
let dir: string;
let file: string;
let initial: string;

const forget = () => {
  fs.rmSync(path.join(dataDir(), 'settings.json'), { force: true });
  fs.rmSync(path.join(dataDir(), 'themes'), { recursive: true, force: true });
};
const themeFile = (slug: string) => path.join(dataDir(), 'themes', `${slug}.markflow-theme.json`);
const studio = () => $('[role="dialog"][aria-labelledby="theme-studio-title"]');
const action = (label: string) => studio().$('.actions').$(`button=${label}`);
const rootVar = (name: string) => browser.execute((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const status = () => browser.execute(() => document.querySelector('[role="dialog"][aria-labelledby="theme-studio-title"] [role="status"]')?.textContent ?? '');
const shownTheme = () => browser.execute(() => document.documentElement.dataset.theme);
const settingsTheme = () => (JSON.parse(fs.readFileSync(path.join(dataDir(), 'settings.json'), 'utf8')) as { theme: { id: string } }).theme.id;

const viewTab = () =>
  browser.execute(() => {
    const tab = [...document.querySelectorAll<HTMLElement>('.ribbon [role="tab"]')].find((e) => e.textContent?.trim() === 'View');
    tab?.click();
  });

async function openStudio(): Promise<void> {
  await viewTab();
  await $('.ribbon [data-cmd="view.themeStudio"]').waitForClickable();
  await $('.ribbon [data-cmd="view.themeStudio"]').click();
  await studio().waitForDisplayed();
  await waitForAny('[data-studio-preview]');
}

describe('Theme Studio', () => {
  before(() => {
    forget();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-studio-'));
    file = path.join(dir, 'studio.md');
    fs.writeFileSync(file, '# Heading\n\nSome *words* and `code`.\n');
  });
  after(async () => {
    await browser.setWindowSize(1200, 800);
    forget();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('opens from View, previews a generated theme without applying it, and Esc closes it with the focus back', async () => {
    await launchWith(file);
    initial = (await shownTheme()) as string;
    const initialAccent = await rootVar('--accent');
    await openStudio();
    await $('input[name="studio-kind"][value="light"]').click();
    await $('input[aria-label="Accent colour (hex)"]').setValue('#e0457b');
    await $('.controls input.text').setValue('E2E Rose');
    await browser.waitUntil(async () => (await browser.execute(() => document.querySelector<HTMLElement>('[data-studio-preview]')!.style.getPropertyValue('--accent'))) === '#e0457b');
    // The page itself is untouched.
    expect(await rootVar('--accent')).toBe(initialAccent);
    expect(await shownTheme()).toBe(initial);
    // Every contrast pair is listed.
    expect(await browser.execute(() => document.querySelectorAll('[data-studio-pairs] tbody tr').length)).toBeGreaterThan(100);
    await browser.keys('Escape');
    await studio().waitForExist({ reverse: true });
    await browser.waitUntil(async () => (await browser.execute(() => document.activeElement?.getAttribute('data-cmd'))) === 'view.themeStudio', { timeoutMsg: 'the focus did not go back to the View > Theme Studio button' });
  });

  it('works at the smallest window: nothing spills sideways and every action stays on screen', async () => {
    await browser.setWindowSize(720, 480);
    await openStudio();
    const box = await browser.execute(() => {
      const d = document.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="theme-studio-title"]')!;
      const r = d.getBoundingClientRect();
      const buttons = [...d.querySelectorAll<HTMLElement>('.actions button')].map((b) => b.getBoundingClientRect());
      const scroll = d.querySelector<HTMLElement>('.scroll')!;
      return {
        left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight,
        buttonsInside: buttons.every((b) => b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight),
        sideways: scroll.scrollWidth > scroll.clientWidth + 1,
        count: buttons.length,
      };
    });
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(box.vw);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(box.vh);
    expect(box.buttonsInside).toBe(true);
    expect(box.sideways).toBe(false);
    expect(box.count).toBe(5);
    await browser.keys('Escape');
    await studio().waitForExist({ reverse: true });
    await browser.setWindowSize(1200, 800);
    // The next test starts from a settled window, not one that is still being resized.
    await browser.waitUntil(async () => (await browser.execute(() => innerWidth)) >= 1100);
  });

  it('saves a user theme (a file in the data folder), lists it in the gallery, and uses it', async () => {
    await openStudio();
    await $('input[name="studio-kind"][value="light"]').click();
    await $('input[aria-label="Accent colour (hex)"]').setValue('#e0457b');
    await $('.controls input.text').setValue('E2E Rose');
    await action('Save').click();
    await browser.waitUntil(async () => (await status()).includes('Saved E2E Rose.'));
    const saved = JSON.parse(fs.readFileSync(themeFile('e2e-rose'), 'utf8')) as { format: string; version: number; theme: { name: string; kind: string; colors: Record<string, string> } };
    expect([saved.format, saved.version, saved.theme.name, saved.theme.kind]).toEqual(['markflow-theme', 1, 'E2E Rose', 'light']);
    expect(saved.theme.colors['--accent']).toBe('#e0457b');
    // Saving applies nothing.
    expect(await shownTheme()).toBe(initial);
    await browser.keys('Escape');
    await studio().waitForExist({ reverse: true });

    // The gallery lists it after the built-in themes.
    await viewTab();
    await $('.ribbon [data-cmd="view.themes"]').click();
    await waitForAny('[role="radio"][data-theme="user:e2e-rose"]');
    const order = await browser.execute(() => [...document.querySelectorAll<HTMLElement>('[role="radio"][data-theme]')].map((e) => e.dataset.theme));
    expect(order.slice(-1)).toEqual(['user:e2e-rose']);
    expect(order).toHaveLength(9);
    // Picking the user tile shows that theme and saves it, the same as a built-in one.
    await $('[role="radio"][data-theme="user:e2e-rose"]').click();
    await browser.waitUntil(async () => (await shownTheme()) === 'user:e2e-rose', { timeoutMsg: 'picking the user tile did not show the theme' });
    expect(await rootVar('--accent')).toBe('#e0457b');
    await browser.waitUntil(() => fs.existsSync(path.join(dataDir(), 'settings.json')) && settingsTheme() === 'user:e2e-rose', { timeoutMsg: 'picking the user tile was not saved in settings.json' });
    // Back to the theme it started from, so the Studio step below shows a change.
    await viewTab();
    await $('.ribbon [data-cmd="view.themes"]').click();
    await $(`[role="radio"][data-theme="${initial}"]`).waitForClickable();
    await $(`[role="radio"][data-theme="${initial}"]`).click();
    await browser.waitUntil(async () => (await shownTheme()) === initial);

    // Use theme: shows at once and is remembered.
    await openStudio();
    await $('input[name="studio-kind"][value="light"]').click();
    await $('input[aria-label="Accent colour (hex)"]').setValue('#e0457b');
    await $('.controls input.text').setValue('E2E Rose');
    await action('Use theme').click();
    await studio().waitForExist({ reverse: true });
    await browser.waitUntil(async () => (await browser.execute(() => document.documentElement.dataset.theme)) === 'user:e2e-rose');
    expect(await rootVar('--accent')).toBe('#e0457b');
    expect(await browser.execute(() => document.documentElement.dataset.themeKind)).toBe('light');
    const settings = JSON.parse(fs.readFileSync(path.join(dataDir(), 'settings.json'), 'utf8')) as { theme: { id: string } };
    expect(settings.theme.id).toBe('user:e2e-rose');
  });

  it('is still the theme after a restart', async () => {
    await launchWith(file);
    await browser.waitUntil(async () => (await browser.execute(() => document.documentElement.dataset.theme)) === 'user:e2e-rose', { timeoutMsg: 'the user theme was not applied after a restart' });
    expect(await rootVar('--accent')).toBe('#e0457b');
    await viewTab();
    await $('.ribbon [data-cmd="view.themes"]').click();
    await waitForAny('[role="radio"][data-theme="user:e2e-rose"][aria-checked="true"]');
    await browser.keys('Escape');
  });

  it('exports a theme file and imports it back (the same theme is not added twice), and imports a VS Code theme', async () => {
    const out = path.join(dir, 'rose.markflow-theme.json');
    await openStudio();
    await $('.controls input.text').setValue('E2E Rose');
    await $('input[aria-label="Accent colour (hex)"]').setValue('#e0457b');
    await $('input[name="studio-kind"][value="light"]').click();
    fs.writeFileSync(dialogFile, JSON.stringify([[out]]));
    await action('Export').click();
    await browser.waitUntil(() => fs.existsSync(out));
    const exported = JSON.parse(fs.readFileSync(out, 'utf8')) as { format: string; theme: unknown };
    expect(exported.format).toBe('markflow-theme');
    expect(exported.theme).toEqual(JSON.parse(fs.readFileSync(themeFile('e2e-rose'), 'utf8')).theme);

    fs.writeFileSync(dialogFile, JSON.stringify([[out]]));
    await action('Import').click();
    await browser.waitUntil(async () => (await status()).includes('Imported E2E Rose.'));
    expect(fs.readdirSync(path.join(dataDir(), 'themes')).filter((f) => f.endsWith('.markflow-theme.json'))).toEqual(['e2e-rose.markflow-theme.json']);

    const vs = path.join(dir, 'night.json');
    fs.writeFileSync(vs, '{\n // a VS Code theme\n "name": "E2E Night", "type": "dark",\n "colors": { "editor.background": "#1e2233", "editor.foreground": "#d4d9ec", },\n "tokenColors": [ { "scope": "markup.heading", "settings": { "foreground": "#ffb86c" } }, ],\n}\n');
    fs.writeFileSync(dialogFile, JSON.stringify([[vs]]));
    await action('Import').click();
    await browser.waitUntil(() => fs.existsSync(themeFile('e2e-night')));
    const night = JSON.parse(fs.readFileSync(themeFile('e2e-night'), 'utf8')) as { theme: { colors: Record<string, string>; syntax: Record<string, string> } };
    expect(night.theme.colors['--bg-editor']).toBe('#1e2233');
    expect(night.theme.syntax['--md-heading']).toBe('#ffb86c');

    // A file that is not a theme is refused and nothing is saved.
    const bad = path.join(dir, 'bad.json');
    fs.writeFileSync(bad, JSON.stringify({ format: 'markflow-theme', version: 1, theme: { name: 'Evil', kind: 'dark' } }));
    fs.writeFileSync(dialogFile, JSON.stringify([[bad]]));
    await action('Import').click();
    await browser.waitUntil(async () => (await status()).includes('Could not import that file'));
    expect(fs.existsSync(themeFile('evil'))).toBe(false);
    await browser.keys('Escape');
    await studio().waitForExist({ reverse: true });
  });

  it('asks before it deletes, and the theme in use falls back to its kind default when it is gone', async () => {
    await openStudio();
    await $('button[aria-label="Delete E2E Night"]').click();
    await expect($('h2=Delete E2E Night?')).toBeDisplayed();
    // Cancel keeps it (and Esc is the same as Cancel, without closing the Studio).
    await browser.keys('Escape');
    await $('h2=Theme Studio').waitForDisplayed();
    expect(fs.existsSync(themeFile('e2e-night'))).toBe(true);
    await $('button[aria-label="Delete E2E Night"]').click();
    await $('button=Delete theme').click();
    await browser.waitUntil(() => !fs.existsSync(themeFile('e2e-night')));
    // Delete the one that is showing: the page falls back at once.
    await $('button[aria-label="Delete E2E Rose"]').click();
    await $('button=Delete theme').click();
    await browser.waitUntil(() => !fs.existsSync(themeFile('e2e-rose')));
    await browser.keys('Escape');
    await studio().waitForExist({ reverse: true });
    // E2E Rose is a light theme: whatever the system is, it falls back to Dawn, the default of its own kind.
    await browser.waitUntil(async () => (await shownTheme()) === 'dawn', { timeoutMsg: 'the page did not fall back from a deleted light theme to Dawn' });
    expect(await rootVar('--accent')).toBe('#3a5bd9');
    await browser.waitUntil(() => settingsTheme() === 'dawn', { timeoutMsg: 'the fallback was not saved in settings.json' });
  });

  it('opened from Preferences, closes with the focus in the editor (the button it came from is gone)', async () => {
    await $('[data-cmd="backstage.open"]').click();
    await $('[role="dialog"][aria-label="File"]').waitForDisplayed();
    await $('nav[aria-label="File pages"] button[data-page="preferences"]').click();
    await $('ul[aria-label="Preferences sections"]').$('button=Appearance').click();
    await $('button=Open Theme Studio').click();
    await studio().waitForDisplayed();
    await waitForAny('[data-studio-preview]');
    await browser.keys('Escape');
    await studio().waitForExist({ reverse: true });
    await browser.waitUntil(async () => (await browser.execute(() => !!document.activeElement?.closest('.cm-editor'))), { timeoutMsg: 'the focus did not return to the editor' });
  });
});

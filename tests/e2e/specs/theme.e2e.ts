import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, $, expect } from '@wdio/globals';
import { dataDir, launchWith, waitForAny } from '../helpers';

let dir: string;
let file: string;
const forgetSettings = () => fs.rmSync(path.join(dataDir(), 'settings.json'), { force: true });

/** View tab, Themes button, then the tile. */
async function pick(id: string): Promise<void> {
  await browser.execute(() => {
    const tab = [...document.querySelectorAll<HTMLElement>('.ribbon [role="tab"]')].find((e) => e.textContent?.trim() === 'View');
    tab?.click();
  });
  await $('.ribbon [data-cmd="view.themes"]').waitForClickable();
  await $('.ribbon [data-cmd="view.themes"]').click();
  await waitForAny(`[role="menuitemradio"][data-theme="${id}"]`);
  await $(`[role="menuitemradio"][data-theme="${id}"]`).click();
  await browser.waitUntil(() => browser.execute((want) => document.documentElement.dataset.theme === want, id), { timeoutMsg: `theme ${id} never showed` });
}

const bgOf = () => browser.execute(() => getComputedStyle(document.documentElement).getPropertyValue('--bg-editor').trim());

describe('themes', () => {
  before(() => {
    forgetSettings();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-theme-'));
    file = path.join(dir, 'theme.md');
    fs.writeFileSync(file, '# Heading\n\nSome *words* and `code`.\n');
  });
  after(() => {
    forgetSettings();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('starts in Dusk, and a theme switch takes at most 30 ms and does not re-create the editor', async () => {
    await launchWith(file);
    expect(await bgOf()).toBe('#121826');
    // Follow system is on by default; the system's own setting would decide what a pick shows, so turn it off first.
    await browser.execute(() => {
      [...document.querySelectorAll<HTMLElement>('.ribbon [role="tab"]')].find((e) => e.textContent?.trim() === 'View')?.click();
    });
    await $('.ribbon [data-cmd="view.followSystem"]').waitForClickable();
    await $('.ribbon [data-cmd="view.followSystem"]').click();

    // Remember the editor: the very same elements must be there after the switches.
    await browser.execute(() => {
      const w = window as unknown as { __editor: Element | null; __content: Element | null };
      w.__editor = document.querySelector('.cm-editor');
      w.__content = document.querySelector('.cm-content');
      performance.clearMeasures('mf-theme-switch');
    });

    const order = ['linen', 'graphite', 'hc-dark', 'fjord', 'tidewater', 'hc-light', 'dawn', 'dusk'];
    for (let round = 0; round < 2; round++) for (const id of order) await pick(id);
    // The last frame of the last switch has been drawn by now.
    await browser.pause(200);

    const { durations, same, editors } = await browser.execute(() => {
      const w = window as unknown as { __editor: Element | null; __content: Element | null };
      return {
        durations: performance.getEntriesByName('mf-theme-switch').map((e) => e.duration),
        same: document.querySelector('.cm-editor') === w.__editor && document.querySelector('.cm-content') === w.__content,
        editors: document.querySelectorAll('.cm-editor').length,
      };
    });
    expect(durations.length).toBeGreaterThanOrEqual(order.length * 2);
    const sorted = [...durations].sort((a, b) => a - b);
    const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]!;
    console.log(`theme switch: ${durations.length} switches, p95 ${p95.toFixed(1)} ms, max ${sorted.at(-1)!.toFixed(1)} ms`);
    expect(p95).toBeLessThanOrEqual(30);
    expect(same).toBe(true);
    expect(editors).toBe(1);
  });

  it('paints the chosen theme in the editor and marks its kind', async () => {
    await pick('linen');
    expect(await bgOf()).toBe('#faf4e8');
    expect(await browser.execute(() => document.documentElement.dataset.themeKind)).toBe('light');
    const editorBg = await browser.execute(() => getComputedStyle(document.querySelector('.cm-editor')!).backgroundColor);
    expect(editorBg).toBe('rgb(250, 244, 232)');
    await pick('hc-dark');
    expect(await browser.execute(() => document.documentElement.dataset.themeKind)).toBe('hc');
  });

  it('shows the gallery with the theme in force checked, and keeps it after a restart', async () => {
    await pick('tidewater');
    await $('.ribbon [data-cmd="view.themes"]').click();
    await waitForAny('[role="menuitemradio"]');
    const checked = await browser.execute(() => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')].map((e) => e.dataset.theme));
    expect(checked).toEqual(['tidewater']);
    await browser.keys(['Escape']);
    await launchWith(file);
    await browser.waitUntil(async () => (await bgOf()) === '#0f2227', { timeoutMsg: 'the saved theme was not applied after a restart' });
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, $, $$, expect } from '@wdio/globals';
import { chord, docArea, launchWith } from '../helpers';

const F1 = '\uE031';

let dir: string;
let file: string;

/** A bare tap of Alt: down, then up with no other key between. */
async function tapAlt() {
  await browser.keys(['Alt']);
  await browser.releaseActions();
}

const tips = () => browser.execute(() => [...document.querySelectorAll('.keytip')].map((e) => e.textContent));
const tabs = () => browser.execute(() => [...document.querySelectorAll('.ribbon [role="tablist"] [role="tab"]')].map((e) => e.textContent?.trim()));
const levels = () => browser.execute(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('[data-group]')].map((g) => [g.dataset.group, g.dataset.level])));
const saved = async () => {
  await chord('Control', 's');
  await browser.pause(300);
  return fs.readFileSync(file, 'utf8');
};

describe('ribbon', () => {
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-ribbon-'));
    file = path.join(dir, 'ribbon.md');
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('shows the tabs, with the Table tab hidden while the caret is in plain text', async () => {
    fs.writeFileSync(file, 'hello world\n\n| a | b |\n|---|---|\n| 1 | 2 |');
    await launchWith(file);
    await $('.ribbon [role="tablist"]').waitForExist();
    await $('.ribbon [role="toolbar"]').waitForExist();
    expect(await tabs()).toEqual(['Home', 'Insert', 'Review', 'View', 'Assist', 'Help']);
    await expect($('.ribbon [role="toolbar"]')).toExist();
  });

  it('a click at the bottom edge of a stacked small button lands on that button', async () => {
    const hits = await browser.execute(() => {
      const out: Array<[string | undefined, string | undefined]> = [];
      for (const el of document.querySelectorAll<HTMLElement>('.ribbon [data-group="text"] .btn.small')) {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 1.5)?.closest<HTMLElement>('[data-cmd]');
        out.push([el.dataset.cmd, hit?.dataset.cmd]);
      }
      return out;
    });
    expect(hits.length).toBeGreaterThan(2);
    for (const [want, got] of hits) expect(got).toBe(want);
  });

  it('Alt, H, B makes the selection bold', async () => {
    await docArea().click();
    await chord('Control', 'Home');
    await browser.keys(['Shift', 'End']);
    await browser.releaseActions();
    await tapAlt();
    await browser.waitUntil(async () => (await tips()).includes('H'), { timeoutMsg: 'no tab KeyTips after Alt' });
    expect(await tips()).toEqual(expect.arrayContaining(['H', 'N', 'W']));
    await browser.keys(['h']);
    await browser.waitUntil(async () => (await tips()).includes('B'), { timeoutMsg: 'no Home KeyTips after H' });
    // Esc steps back to the tabs, H goes in again.
    await browser.keys(['Escape']);
    await browser.waitUntil(async () => !(await tips()).includes('B'));
    expect(await tips()).toContain('H');
    await browser.keys(['h']);
    await browser.waitUntil(async () => (await tips()).includes('B'));
    await browser.keys(['b']);
    await browser.waitUntil(async () => (await tips()).length === 0, { timeoutMsg: 'KeyTips stayed after running a command' });
    expect(await saved()).toContain('**hello world**');
  });

  it('shows the Table tab only while the caret is inside a table', async () => {
    await docArea().click();
    await chord('Control', 'End');
    await browser.waitUntil(async () => (await tabs()).includes('Table'), { timeoutMsg: 'the Table tab never appeared' });
    await chord('Control', 'Home');
    await browser.waitUntil(async () => !(await tabs()).includes('Table'), { timeoutMsg: 'the Table tab never went away' });
  });

  it('keeps every group on the ribbon at 1400 px and folds some into flyouts as the window narrows to its minimum', async () => {
    await browser.setWindowSize(1400, 800);
    await browser.waitUntil(async () => (await browser.execute(() => window.innerWidth)) >= 1380);
    await browser.waitUntil(async () => Object.values(await levels()).every((l) => l !== 'flyout'), { timeoutMsg: `groups folded at 1400: ${JSON.stringify(await levels())}` });
    await browser.setWindowSize(720, 800);
    await browser.waitUntil(async () => Object.values(await levels()).some((l) => l === 'flyout'), { timeoutMsg: `nothing folded at 720: ${JSON.stringify(await levels())}` });
    await browser.setWindowSize(1400, 800);
    await browser.waitUntil(async () => Object.values(await levels()).every((l) => l !== 'flyout'), { timeoutMsg: 'groups did not unfold again' });
  });

  it('Ctrl+F1 collapses to tabs only and back', async () => {
    await docArea().click();
    await chord('Control', F1);
    await browser.waitUntil(async () => !(await $('.ribbon [role="toolbar"]').isExisting()), { timeoutMsg: 'the ribbon did not collapse' });
    await $('.ribbon [role="tab"][aria-selected="true"]').click();
    await $('.ribbon [role="toolbar"]').waitForExist();
    await browser.keys(['Escape']);
    await browser.waitUntil(async () => !(await $('.ribbon [role="toolbar"]').isExisting()));
    await docArea().click();
    await chord('Control', F1);
    await $('.ribbon [role="toolbar"]').waitForExist();
    expect((await $$('.ribbon [role="toolbar"] [data-cmd]')).length).toBeGreaterThan(0);
  });
});

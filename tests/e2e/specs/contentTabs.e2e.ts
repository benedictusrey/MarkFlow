import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, $, expect } from '@wdio/globals';
import { chord, docArea, launchWith } from '../helpers';

let dir: string;
let file: string;

async function tapAlt() {
  await browser.keys(['Alt']);
  await browser.releaseActions();
}
const tips = () => browser.execute(() => [...document.querySelectorAll('.keytip')].map((e) => e.textContent));
const tabs = () => browser.execute(() => [...document.querySelectorAll('.ribbon [role="tablist"] [role="tab"]')].map((e) => e.textContent?.trim()));
const saved = async () => {
  await chord('Control', 's');
  await browser.pause(300);
  return fs.readFileSync(file, 'utf8');
};

describe('Insert, find and the Code tab', () => {
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-content-'));
    file = path.join(dir, 'content.md');
    fs.writeFileSync(file, 'alpha beta alpha\n\n```js\nlet x = 1;\n```\n');
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('Alt, N, T B opens the table picker and Enter inserts the table', async () => {
    await launchWith(file);
    await docArea().click();
    await chord('Control', 'Home');
    await tapAlt();
    await browser.waitUntil(async () => (await tips()).includes('N'));
    await browser.keys(['n']);
    await browser.waitUntil(async () => (await tips()).some((t) => t === 'TB' || t === 'T'), { timeoutMsg: 'no Insert KeyTips' });
    await browser.keys(['t', 'b']);
    await $('[role="grid"]').waitForExist({ timeoutMsg: 'the table picker did not open' });
    await browser.keys(['Enter']);
    await browser.waitUntil(async () => !(await $('[role="grid"]').isExisting()));
    expect(await saved()).toContain('| Column 1 | Column 2 | Column 3 |');
  });

  it('Ctrl+F opens the search panel and marks the matches', async () => {
    await docArea().click();
    await chord('Control', 'f');
    await $('.cm-search').waitForExist({ timeoutMsg: 'no search panel' });
    await browser.keys(['a', 'l', 'p', 'h', 'a']);
    await browser.waitUntil(async () => (await browser.execute(() => document.querySelectorAll('.cm-searchMatch').length)) >= 2, { timeoutMsg: 'no matches were marked' });
    await browser.keys(['Escape']);
    await browser.waitUntil(async () => !(await $('.cm-search').isExisting()));
  });

  it('the Code tab appears while the caret is in a fenced block', async () => {
    await docArea().click();
    await chord('Control', 'End');
    await browser.keys(['ArrowUp', 'ArrowUp']);
    await browser.waitUntil(async () => (await tabs()).includes('Code'), { timeoutMsg: `no Code tab: ${JSON.stringify(await tabs())}` });
  });
});

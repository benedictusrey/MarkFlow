import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $, $$, expect } from '@wdio/globals';
import { chord, dataDir, docArea, docText, wipeRecovery } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const application = path.join(root, 'src-tauri', 'target', 'debug', 'markflow.exe');
const session = () => path.join(dataDir(), 'session.json');

let dir: string;
const at = (...p: string[]) => path.join(dir, ...p);
const tabs = () => $$('[aria-label="Open documents"] [role="tab"] .name').map((e) => e.getText());
const row = (name: string) => $(`//*[@role="treeitem"][.//*[text()="${name}"]]`);
const item = (name: string) => $(`//*[@role="menuitem"][.//*[text()="${name}"]]`);

async function launch(answers: string[][] = []): Promise<void> {
  wipeRecovery();
  fs.writeFileSync(process.env.MARKFLOW_TEST_DIALOG!, JSON.stringify(answers));
  await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
  await docArea().waitForExist();
}

describe('files, organised', () => {
  before(() => {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-e2e-org-')));
    fs.mkdirSync(at('sub'));
    for (const n of ['a', 'b', 'c']) fs.writeFileSync(at(`${n}.md`), `# ${n}\n`);
    fs.copyFileSync(path.join(root, 'tests', 'e2e', 'fixtures', 'report.docx'), at('report.docx'));
  });
  after(async () => {
    if (await $('aside[aria-label="Sidebar"]').isExisting()) await chord('Control', 'Shift', 'e');
    fs.rmSync(session(), { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('the tab menu pins; Ctrl+Shift+T brings a closed file back', async () => {
    await launch([[at('a.md'), at('b.md'), at('c.md')]]);
    await chord('Control', 'o');
    await browser.waitUntil(async () => (await $$('[aria-label="Open documents"] [role="tab"]')).length === 3);
    // A right click: the driver's Shift+F10 raises no context menu, though the real key does.
    await $('[aria-label="Open documents"] [role="tab"][aria-selected="true"]').click({ button: 'right' });
    await item('Pin tab').waitForDisplayed();
    await item('Pin tab').click();
    expect(await tabs()).toEqual(['c.md', 'a.md', 'b.md']);
    await $('//*[@role="tab"][.//*[text()="b.md"]]').click();
    await chord('Control', 'w');
    await browser.waitUntil(async () => (await $$('[aria-label="Open documents"] [role="tab"]')).length === 2);
    await chord('Control', 'Shift', 't');
    await browser.waitUntil(async () => (await $$('[aria-label="Open documents"] [role="tab"]')).length === 3);
    await browser.pause(800);
  });

  it('the next start brings back the files, their order and the pin', async () => {
    await launch([[dir]]);
    await browser.waitUntil(async () => (await $$('[aria-label="Open documents"] [role="tab"]')).length === 3, { timeoutMsg: 'the last session did not come back' });
    expect(await tabs()).toEqual(['c.md', 'a.md', 'b.md']);
    await expect($('.tab.active')).toHaveText(expect.stringContaining('b.md'));
    await expect($('.tab.pinned')).toHaveText(expect.stringContaining('c.md'));
  });

  it('a file dragged onto a folder moves there, and its tab follows', async () => {
    await chord('Control', 'Shift', 'p');
    const box = $('[role="combobox"]');
    await box.waitForDisplayed();
    await box.setValue('open folder');
    await browser.keys('Enter');
    await row('sub').waitForDisplayed();
    await row('a.md').dragAndDrop(await row('sub'));
    await browser.waitUntil(() => fs.existsSync(at('sub', 'a.md')), { timeoutMsg: 'the file did not move' });
    expect(fs.existsSync(at('a.md'))).toBe(false);
    await browser.waitUntil(() => fs.readFileSync(session(), 'utf8').includes(JSON.stringify(at('sub', 'a.md')).slice(1, -1)), { timeoutMsg: 'the tab did not follow' });
  });

  it('cut and paste moves with the keyboard alone', async () => {
    const focus = (name: string) =>
      browser.execute((n) => [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find((e) => e.dataset.path?.endsWith(n))!.focus(), name);
    await focus('b.md');
    await chord('Control', 'x');
    await focus('sub');
    await chord('Control', 'v');
    await browser.waitUntil(() => fs.existsSync(at('sub', 'b.md')), { timeoutMsg: 'the file did not move' });
  });

  it('a Word document opens as a new Markdown document', async () => {
    const before = fs.readFileSync(at('report.docx'));
    await launch([[at('report.docx')]]);
    await chord('Control', 'o');
    await browser.waitUntil(async () => (await docText()).includes('Quarterly report'));
    expect(await docText()).toContain('Sales went');
    await expect($('.tab.active')).toHaveAttribute('data-dirty', 'true');
    expect(fs.readFileSync(at('report.docx')).equals(before)).toBe(true);
  });
});

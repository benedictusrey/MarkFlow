import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, $, expect } from '@wdio/globals';
import { chord, launchWith, typeInDoc } from '../helpers';

const bytes = (file: string) => fs.readFileSync(file);

describe('title bar and status bar', () => {
  let dir: string;
  let file: string;

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-titlebar-'));
    file = path.join(dir, 'crlf.md');
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('draws the document name and shows Edited after typing, while the window title stays as it was', async () => {
    fs.writeFileSync(file, '# Notes\r\n\r\nSecond line.\r\n');
    await launchWith(file);
    const name = $('.titlebar .name');
    await expect(name).toHaveText('crlf.md');
    await expect($('.titlebar .edited')).not.toExist();
    await typeInDoc(' more');
    await expect($('.titlebar .edited')).toHaveText('Edited');
    expect(await browser.getTitle()).toBe('crlf.md — MarkFlow');
  });

  it('has the command search box (disabled until the palette exists), the QAT and the three window buttons', async () => {
    await expect($('.titlebar .search')).toBeDisabled();
    await expect($('.titlebar .search')).toHaveText(expect.stringContaining('Alt+Q'));
    const qat = await browser.execute(() => [...document.querySelectorAll('.titlebar [role="toolbar"] button')].map((b) => b.getAttribute('aria-label')));
    expect(qat.length).toBe(3);
    expect(qat[0]).toMatch(/^Save/);
    const controls = await browser.execute(() => [...document.querySelectorAll('.titlebar .controls button')].map((b) => b.getAttribute('aria-label')));
    expect(controls).toEqual(['Minimise', expect.stringMatching(/^(Maximise|Restore down)$/), 'Close']);
  });

  it('maximise and restore change the window and the button follows', async () => {
    const label = () => browser.execute(() => document.querySelector('.titlebar .controls button:nth-child(2)')?.getAttribute('aria-label'));
    const before = await label();
    await $('.titlebar .controls button:nth-child(2)').click();
    await browser.waitUntil(async () => (await label()) !== before, { timeoutMsg: 'the maximise button never changed' });
    await $('.titlebar .controls button:nth-child(2)').click();
    await browser.waitUntil(async () => (await label()) === before, { timeoutMsg: 'the window never came back' });
  });

  it('the status bar shows CRLF; the line-ending menu converts to LF on the next save', async () => {
    fs.writeFileSync(file, '# Notes\r\n\r\nSecond line.\r\n');
    await launchWith(file);
    const eol = $('.status button[aria-label^="Line endings"]');
    await expect(eol).toHaveText('CRLF');
    await eol.click();
    const lf = $('[role="menuitemradio"][aria-checked="false"]');
    await lf.waitForExist();
    await expect(lf).toHaveText(expect.stringContaining('LF'));
    await lf.click();
    await expect(eol).toHaveText('LF');
    await expect($('.titlebar .edited')).toHaveText('Edited');
    await expect($('.status .save')).toHaveText('Edited');
    await chord('Control', 's');
    await expect($('.status .save')).toHaveText('Saved');
    const saved = bytes(file).toString('latin1');
    expect(saved).toBe('# Notes\n\nSecond line.\n');
  });

  it('shows the caret position and the word count', async () => {
    fs.writeFileSync(file, '# Notes\r\n\r\nSecond line.\r\n');
    await launchWith(file);
    await docClick();
    await expect($('.status button[aria-label^="Document statistics"]')).toHaveText('3 words');
    await expect($('.status button:first-child')).toHaveText(expect.stringMatching(/^Ln \d+, Col \d+$/));
  });
});

async function docClick() {
  await $('.cm-content[aria-label="Document"]').click();
  await chord('Control', 'Home');
}

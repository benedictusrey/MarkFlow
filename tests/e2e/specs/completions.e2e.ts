import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, $, expect } from '@wdio/globals';
import { docText, launchWith, typeInDoc, waitForAny } from '../helpers';

describe('completions', () => {
  let dir: string;
  let file: string;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-e2e-complete-'));
    file = path.join(dir, 'main.md');
    fs.writeFileSync(file, '# Main\n\n## Second part\n\n');
    fs.writeFileSync(path.join(dir, 'other-note.md'), '# Other\n');
    fs.writeFileSync(path.join(dir, 'zeta.md'), '# Zeta\n');
    fs.writeFileSync(path.join(dir, '.hidden.md'), '# Hidden\n');
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('lists the files beside the document after "](./", Enter inserts the one picked, and the file on disk is untouched', async () => {
    const before = fs.readFileSync(file);
    await launchWith(file);
    await typeInDoc('[see](./oth');
    // After the typing pause the popover appears under the caret.
    await waitForAny('.cm-tooltip-autocomplete li');
    const rows = await browser.execute(() => [...document.querySelectorAll('.cm-tooltip-autocomplete li')].map((l) => l.textContent ?? ''));
    expect(rows).toEqual(['other-note.md']);
    // Keys pressed in the first moments after it opens are not taken by it (a person has not seen it yet).
    await browser.pause(200);
    await browser.keys('Enter');
    // The link's brackets are folded away from the page text, so look for the part after them.
    await browser.waitUntil(async () => (await docText()).includes('(./other-note.md'));
    expect(await docText()).not.toContain('othplain');
    await $('.cm-tooltip-autocomplete').waitForExist({ reverse: true });
    expect(fs.readFileSync(file).equals(before)).toBe(true);
  });

  it('lists the headings of this document after "](#", Esc closes it, and plain prose never opens it', async () => {
    await typeInDoc('\n\nplain words, and so on. ');
    await browser.pause(700);
    await expect($('.cm-tooltip-autocomplete')).not.toExist();
    await typeInDoc('[x](#sec');
    await waitForAny('.cm-tooltip-autocomplete li');
    const rows = await browser.execute(() => [...document.querySelectorAll('.cm-tooltip-autocomplete li')].map((l) => l.textContent ?? ''));
    expect(rows[0]).toContain('second-part');
    await browser.keys('Escape');
    await $('.cm-tooltip-autocomplete').waitForExist({ reverse: true });
    // Esc closed the popover only; the text stays as typed.
    expect(await docText()).toContain('(#sec');
  });
});

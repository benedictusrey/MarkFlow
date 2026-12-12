import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, $, expect } from '@wdio/globals';
import { launchWith, waitForAny } from '../helpers';

/** What the Review pane lists, one string per row. */
const reviewRows = (): Promise<string[]> => browser.execute(() => [...document.querySelectorAll('button.row')].map((r) => r.textContent ?? ''));

describe('spelling and Markdown checks from Rust', () => {
  let dir: string;
  let file: string;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-e2e-checks-'));
    file = path.join(dir, 'checks.md');
    fs.writeFileSync(file, '# Notes\n\n### Deep heading\n\nThis line has a typo: teh word.\n');
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('underlines a misspelling in coral wavy and a heading jump, and the Review pane lists both', async () => {
    const before = fs.readFileSync(file);
    await launchWith(file);

    // Past the quiet window, without typing: the checks run in Rust and the underlines appear.
    await waitForAny('.cm-content .mf-diag-hygiene');
    const spelling = await browser.execute(async () => {
      const invoke = (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<{ available: boolean }> } }).__TAURI_INTERNALS__.invoke;
      return (await invoke('suggest_spell_languages', { setting: 'auto' })).available;
    });
    if (!spelling) {
      console.log('SKIPPED the spelling half: ISpellCheckerFactory is not available on this machine');
    } else {
      await waitForAny('.cm-content .mf-diag-spelling');
      expect(await $('.cm-content .mf-diag-spelling').getText()).toBe('teh');
      // The kinds draw with their own tokens: wavy for spelling, dotted for hygiene.
      const styles = await browser.execute(() => {
        const s = getComputedStyle(document.querySelector('.cm-content .mf-diag-spelling')!);
        const h = getComputedStyle(document.querySelector('.cm-content .mf-diag-hygiene')!);
        return { spelling: s.textDecorationStyle, hygiene: h.textDecorationStyle };
      });
      expect(styles).toEqual({ spelling: 'wavy', hygiene: 'dotted' });
    }
    expect(await $('.cm-content .mf-diag-hygiene').getText()).toBe('Deep heading');

    // The Review pane lists them (Ctrl+Shift+R toggles it, and an earlier run may have left it open).
    await $('.cm-content').click();
    const open = await browser.execute(() => document.querySelector('button.row') !== null);
    if (!open) {
      await browser.keys(['Control', 'Shift', 'r']);
      await browser.releaseActions();
    }
    await waitForAny('button.row');
    const rows = await reviewRows();
    expect(rows.some((r) => r.includes('Deep heading'))).toBe(true);
    if (spelling) expect(rows.some((r) => r.includes('teh'))).toBe(true);

    // Nothing was written to the document.
    expect(fs.readFileSync(file).equals(before)).toBe(true);
  });
});

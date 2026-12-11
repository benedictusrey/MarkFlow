import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, $, $$, expect } from '@wdio/globals';
import { makeFixture } from '../../../scripts/bench-typing';
import { chord, docArea, launchWith, waitForAny } from '../helpers';

const SWITCH_BUDGET_MS = 50;

let dir: string;
let file: string;

/** The number N of "## Section N" nearest the top of the editor's viewport. */
const editorTopSection = () =>
  browser.execute(() => {
    const sc = document.querySelector('.cm-scroller') as HTMLElement;
    const top = sc.getBoundingClientRect().top;
    for (const line of document.querySelectorAll('.cm-content .cm-line')) {
      const r = line.getBoundingClientRect();
      if (r.bottom <= top + 1) continue;
      // The first visible heading, or the section the first visible line belongs to.
      const m = /^Section (\d+)/.exec(line.textContent ?? '');
      if (m) return { n: Number(m[1]), offset: r.top - top };
    }
    return null;
  });

/** The same for the preview: the first h2 whose bottom is below the top edge. */
const previewTopSection = () =>
  browser.execute(() => {
    const sc = document.querySelector('.mf-preview') as HTMLElement;
    const top = sc.getBoundingClientRect().top;
    for (const h of document.querySelectorAll('.mf-prose h2')) {
      const r = h.getBoundingClientRect();
      if (r.bottom <= top + 1) continue;
      const m = /^Section (\d+)/.exec(h.textContent ?? '');
      if (m) return { n: Number(m[1]), offset: r.top - top };
    }
    return null;
  });

const wheel = (selector: string, deltaY: number) =>
  browser.action('wheel').scroll({ x: 0, y: 0, deltaX: 0, deltaY, origin: $(selector), duration: 0 }).perform();

/** In-page probe: from a Ctrl+E keydown to the first patched frame of the preview. */
const installProbe = () =>
  browser.execute(() => {
    const w = window as unknown as { __sw: { t0: number; patched: number; frame: number }[]; __cur?: { t0: number; patched: number; frame: number } };
    w.__sw = [];
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.ctrlKey && e.key === 'e') w.__cur = { t0: performance.now(), patched: 0, frame: 0 };
      },
      true,
    );
    document.addEventListener('mf-patched', (e) => {
      const cur = w.__cur;
      if (!cur || cur.patched || (e as CustomEvent).detail.enhanced) return;
      cur.patched = performance.now();
      requestAnimationFrame(() => {
        cur.frame = performance.now();
        w.__sw.push(cur);
      });
    });
  });

const lastSwitch = () =>
  browser.execute(() => {
    const w = window as unknown as { __sw: { t0: number; patched: number; frame: number }[] };
    const sw = w.__sw[w.__sw.length - 1]!;
    return { patched: sw.patched - sw.t0, frame: sw.frame - sw.t0 };
  });

describe('Markdown | Preview, split view and scroll sync on a 100 KB document', () => {
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-mode-'));
    file = path.join(dir, 'big.md');
    fs.writeFileSync(file, makeFixture(100_000));
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('opens in Markdown with the switch in the doc bar', async () => {
    await launchWith(file);
    await expect($('[role="radiogroup"]')).toBeDisplayed();
    await expect($('[role="radio"][aria-checked="true"]')).toHaveAttribute('aria-label', expect.stringContaining('Markdown'));
    await expect($('.mf-prose')).not.toExist();
    await installProbe();
  });

  it('keeps the reading position from Markdown to Preview and back (Ctrl+E)', async () => {
    // Bring "Section 40" to the top of the editor.
    await browser.execute(() => {
      const sc = document.querySelector('.cm-scroller') as HTMLElement;
      sc.scrollTop = sc.scrollHeight * 0.4;
    });
    await browser.pause(300);
    await browser.execute(() => {
      const sc = document.querySelector('.cm-scroller') as HTMLElement;
      const line = [...document.querySelectorAll('.cm-content .cm-line')].find((l) => /^Section \d+/.test(l.textContent ?? ''))!;
      sc.scrollTop += line.getBoundingClientRect().top - sc.getBoundingClientRect().top;
    });
    await browser.pause(300);
    const before = (await editorTopSection())!;
    expect(before.n).toBeGreaterThan(10);

    await chord('Control', 'e');
    await waitForAny('.mf-prose h2');
    await browser.pause(400);
    console.log('first switch of a document never rendered, ms from keydown:', JSON.stringify(await lastSwitch()));
    const inPreview = (await previewTopSection())!;
    console.log('editor top', JSON.stringify(before), 'preview top', JSON.stringify(inPreview));
    expect(inPreview.n).toBe(before.n);
    // ±1 line of body text.
    expect(Math.abs(inPreview.offset)).toBeLessThan(30);
    await expect($('.mf-preview')).toBeFocused();

    // Read on in the preview, then back.
    await browser.execute(() => {
      const sc = document.querySelector('.mf-preview') as HTMLElement;
      const hs = [...document.querySelectorAll('.mf-prose h2')];
      const h = hs.find((x) => /^Section 70/.test(x.textContent ?? ''))!;
      sc.scrollTop += h.getBoundingClientRect().top - sc.getBoundingClientRect().top;
    });
    await browser.pause(200);
    const readingAt = (await previewTopSection())!;
    await chord('Control', 'e');
    await browser.pause(400);
    await expect($('.mf-prose')).not.toExist();
    const back = (await editorTopSection())!;
    console.log('editor after preview', JSON.stringify(back));
    // The block at the top of the preview is the one at the top of the editor (the first heading below it is the same, about as far down).
    expect(back.n).toBe(readingAt.n);
    expect(Math.abs(back.offset - readingAt.offset)).toBeLessThan(150);
    await expect(docArea()).toBeFocused();
  });

  it('shows Preview within 50 ms of the shortcut at p95 (100 KB, after a warm-up)', async () => {
    const runs: Array<{ kind: string; patched: number; frame: number }> = [];
    const WARM_UP = 4;
    const MEASURED = 20;
    for (let i = 0; i < WARM_UP + MEASURED; i++) {
      // Edit on the odd runs: the text then differs from the last render, which is shown at once while Rust renders anew.
      if (i % 2 === 1) {
        await docArea().click();
        await browser.keys(['x']);
        await browser.pause(1500);
      }
      const had = await browser.execute(() => (window as unknown as { __sw: unknown[] }).__sw.length);
      await chord('Control', 'e');
      await browser.waitUntil(async () => (await browser.execute(() => (window as unknown as { __sw: unknown[] }).__sw.length)) > had, { timeout: 5000 });
      const last = await lastSwitch();
      if (i >= WARM_UP) runs.push({ kind: i % 2 === 1 ? 'after an edit' : 'unchanged', ...last });
      await browser.pause(500);
      await chord('Control', 'e'); // back to Markdown
      await browser.pause(300);
    }
    const sorted = runs.map((r) => r.frame).sort((x, y) => x - y);
    const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]!;
    console.log('switch to Preview, ms from keydown:', JSON.stringify({ p50: sorted[Math.floor(sorted.length / 2)], p95, max: sorted.at(-1), runs }));
    expect(p95).toBeLessThanOrEqual(SWITCH_BUDGET_MS);
  });

  it('split view: both panes visible, scrolling either one moves the other', async () => {
    await chord('Control', '\\');
    await expect($('[role="separator"]')).toBeDisplayed();
    await waitForAny('.mf-prose h2');
    await browser.pause(500);

    await wheel('.cm-scroller', 6000);
    await browser.pause(500);
    const e1 = (await editorTopSection())!;
    const p1 = (await previewTopSection())!;
    console.log('after scrolling the editor: editor', JSON.stringify(e1), 'preview', JSON.stringify(p1));
    expect(Math.abs(e1.n - p1.n)).toBeLessThanOrEqual(1);
    expect(e1.n).toBeGreaterThan(3);

    await wheel('.mf-preview', 8000);
    await browser.pause(500);
    const e2 = (await editorTopSection())!;
    const p2 = (await previewTopSection())!;
    console.log('after scrolling the preview: editor', JSON.stringify(e2), 'preview', JSON.stringify(p2));
    expect(Math.abs(e2.n - p2.n)).toBeLessThanOrEqual(1);
    expect(e2.n).toBeGreaterThan(e1.n);
  });

  it('the divider moves with the arrow keys within 30 to 70 percent', async () => {
    const sep = $('[role="separator"]');
    await expect(sep).toHaveAttribute('aria-valuenow', '50');
    await sep.click();
    await browser.keys(['ArrowRight']);
    await expect(sep).toHaveAttribute('aria-valuenow', '55');
    for (let i = 0; i < 6; i++) await browser.keys(['ArrowRight']);
    await expect(sep).toHaveAttribute('aria-valuenow', '70');
    for (let i = 0; i < 10; i++) await browser.keys(['ArrowLeft']);
    await expect(sep).toHaveAttribute('aria-valuenow', '30');
  });

  it('double click in the preview puts the caret in that block (split) or switches to Markdown', async () => {
    await chord('Control', '\\');
    await expect($('[role="separator"]')).not.toExist();
    await chord('Control', 'e');
    await waitForAny('.mf-prose h2');
    await browser.pause(400);
    const k = await browser.execute(() => {
      const hs = [...document.querySelectorAll('.mf-prose h2')];
      const top = (document.querySelector('.mf-preview') as HTMLElement).getBoundingClientRect().top;
      return hs.findIndex((x) => x.getBoundingClientRect().top > top + 20);
    });
    const hs = await $$('.mf-prose h2');
    const h = await hs[k]!.getText();
    await hs[k]!.doubleClick();
    await $('.cm-content').waitForDisplayed();
    await browser.pause(300);
    await expect($('.mf-prose')).not.toExist();
    const caretLine = await browser.execute(() => {
      const sel = getSelection();
      return sel?.anchorNode?.parentElement?.closest('.cm-line')?.textContent ?? null;
    });
    expect(caretLine).toContain(String(h));
  });
});

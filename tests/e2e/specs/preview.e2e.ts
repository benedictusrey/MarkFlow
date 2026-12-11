import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $, expect } from '@wdio/globals';
import { chord, launchWith, waitForAny } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const fixtures = path.join(root, 'tests', 'e2e', 'fixtures');
const shots = path.join(root, '.tools', 'shots');

describe('the kitchen-sink document in Preview', () => {
  let dir: string;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-sink-'));
    for (const f of ['kitchen-sink.md', 'kitchen-sink.png']) fs.copyFileSync(path.join(fixtures, f), path.join(dir, f));
    fs.mkdirSync(shots, { recursive: true });
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('draws every kind of block, in Dusk and in Dawn', async () => {
    await launchWith(path.join(dir, 'kitchen-sink.md'));
    await browser.setWindowSize(1200, 800);
    await chord('Control', 'e');
    await waitForAny('.mf-prose h1');
    // Math, diagrams and highlighted code are drawn after the first patch.
    await waitForAny('.mf-prose .katex', 15000);
    await waitForAny('.mf-prose svg', 20000);
    await browser.pause(800);

    const report = await browser.execute(() => {
      const prose = document.querySelector('.mf-prose') as HTMLElement;
      const scroller = document.querySelector('.mf-preview') as HTMLElement;
      return {
        katex: prose.querySelectorAll('.katex').length,
        svg: prose.querySelectorAll('svg').length,
        highlighted: prose.querySelectorAll('pre code span').length,
        alerts: prose.querySelectorAll('.markdown-alert').length,
        tables: prose.querySelectorAll('table').length,
        overflowX: scroller.scrollWidth > scroller.clientWidth,
        proseOverflow: [...prose.querySelectorAll('*')].filter((e) => (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 1 && getComputedStyle(e).overflowX === 'visible' && e.tagName !== 'svg').map((e) => e.tagName).slice(0, 5),
      };
    });
    console.log('kitchen sink:', JSON.stringify(report));
    expect(report.katex).toBeGreaterThan(0);
    expect(report.svg).toBeGreaterThan(0);
    expect(report.highlighted).toBeGreaterThan(5);
    expect(report.alerts).toBe(5);
    expect(report.overflowX).toBe(false);

    for (const theme of ['dusk', 'dawn']) {
      await browser.execute((name) => {
        document.documentElement.dataset.theme = name;
      }, theme);
      // Diagrams take their colours when drawn: draw the page again in the new theme.
      await chord('Control', 'e');
      await chord('Control', 'e');
      await waitForAny('.mf-prose svg', 20000);
      await browser.pause(1500);
      const pages = await browser.execute(() => {
        const s = document.querySelector('.mf-preview') as HTMLElement;
        s.scrollTop = 0;
        return Math.ceil(s.scrollHeight / (s.clientHeight - 80));
      });
      for (let i = 0; i < pages; i++) {
        await browser.execute((n) => {
          const s = document.querySelector('.mf-preview') as HTMLElement;
          s.scrollTop = n * (s.clientHeight - 80);
        }, i);
        await browser.pause(250);
        await browser.saveScreenshot(path.join(shots, `kitchen-sink-${theme}-${i + 1}.png`));
      }
      console.log(`${theme}: ${pages} screenshots`);
    }
  });
});

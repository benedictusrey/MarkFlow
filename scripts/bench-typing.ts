// Typing-latency benchmark (A15: keystroke to paint, 8 ms p95 on a 100 KB document).
//
// Runs inside the end-to-end harness: `npm run e2e -- --spec tests/e2e/specs/typing.e2e.ts`. This module
// holds the pieces the spec uses: a fixture generator, the in-page probe and the statistics.
//
// What is measured: real key events go in through WebDriver. In the page, `keydown` stamps the start; a
// MutationObserver on the editor sees the DOM CodeMirror produced, forces style and layout, and stamps the
// end ("ready to paint"). A requestAnimationFrame callback closes each sample, so everything that happens
// before the frame is included; the wait for the display's refresh itself is not (it is up to 16.7 ms on
// a 60 Hz screen whatever the page does), and is reported separately as `toFrame`.
import type { Browser } from 'webdriverio';

/** A Markdown document of about `bytes` bytes: headings, styled paragraphs, lists, tasks, tables, code, images. */
export function makeFixture(bytes: number): string {
  const parts: string[] = [];
  let size = 0;
  for (let i = 0; size < bytes; i++) {
    const block = [
      `## Section ${i}\n`,
      `The quick **brown** fox jumps over the *lazy* dog, see [the docs](https://example.com/page/${i}) and \`inline code ${i}\`. ` +
        `Writing flows when the editor stays out of the way; paragraph ${i} has ~~struck~~ words, and a long tail of plain text to wrap onto several lines.\n`,
      `- [ ] task ${i} open\n- [x] task ${i} done\n- plain item ${i}\n`,
      `> A quoted line for section ${i}.\n`,
      `| name | value | note |\n|---|---|---|\n| alpha ${i} | ${i * 3} | short |\n| beta | ${i * 7} | a longer note here |\n`,
      i % 25 === 0 ? `![figure ${i}](images/figure-${i}.png)\n` : '',
      i % 10 === 0 ? '```ts\nconst answer = 42;\nconsole.log(answer);\n```\n' : '',
      i % 15 === 0 ? '---\n' : '',
    ].join('\n');
    parts.push(block);
    size += block.length + 1;
  }
  return '# Typing benchmark\n\n' + parts.join('\n');
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

export interface TypingStats {
  samples: number;
  p50: number;
  p95: number;
  max: number;
  toFrame: { p50: number; p95: number };
}

interface Sample {
  ready: number;
  frame: number;
}

/** Install the probe in the page. It keeps going until `collect` is called. */
export async function installProbe(browser: Browser): Promise<void> {
  await browser.execute(() => {
    const content = document.querySelector('.cm-content')!;
    const w = window as unknown as { __typing?: { samples: Sample[]; stop: () => void } };
    w.__typing?.stop();
    const samples: Sample[] = [];
    let start = 0;
    let ready = 0;
    let armed = false;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.length !== 1) return;
      start = e.timeStamp;
      ready = 0;
      armed = true;
    };
    const mo = new MutationObserver(() => {
      if (!armed) return;
      void (content as HTMLElement).offsetHeight; // force style and layout
      ready = performance.now();
    });
    mo.observe(content, { subtree: true, childList: true, characterData: true, attributes: true });
    const frame = () => {
      if (armed && ready) {
        samples.push({ ready: ready - start, frame: performance.now() - start });
        armed = false;
      }
      raf = requestAnimationFrame(frame);
    };
    let raf = requestAnimationFrame(frame);
    document.addEventListener('keydown', onKey, true);
    w.__typing = {
      samples,
      stop() {
        mo.disconnect();
        cancelAnimationFrame(raf);
        document.removeEventListener('keydown', onKey, true);
      },
    };
  });
}

/** Stop the probe and summarise what it saw. */
export async function collect(browser: Browser): Promise<TypingStats> {
  const samples = (await browser.execute(() => {
    const w = window as unknown as { __typing: { samples: Array<{ ready: number; frame: number }>; stop: () => void } };
    w.__typing.stop();
    return w.__typing.samples;
  })) as Sample[];
  const ready = samples.map((s) => s.ready);
  const frame = samples.map((s) => s.frame);
  return {
    samples: samples.length,
    p50: percentile(ready, 50),
    p95: percentile(ready, 95),
    max: Math.max(...ready),
    toFrame: { p50: percentile(frame, 50), p95: percentile(frame, 95) },
  };
}

export const format = (s: TypingStats): string =>
  `typing: ${s.samples} keystrokes, ready-to-paint p50 ${s.p50.toFixed(1)} ms, p95 ${s.p95.toFixed(1)} ms, max ${s.max.toFixed(1)} ms; to next frame p50 ${s.toFrame.p50.toFixed(1)} ms, p95 ${s.toFrame.p95.toFixed(1)} ms`;

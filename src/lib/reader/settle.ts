// The browser skips laying out blocks that are off screen (`content-visibility: auto`) and guesses their height, so
// the page changed length while it was scrolled and the scroll bar crept. Each block is laid out once instead, a few
// per frame after the page is on screen; the browser remembers the height it had. Once all of them are known the skipping
// stops altogether (`mf-settled`): laying blocks out as they came into view was what made scrolling stutter.

const PER_FRAME = 40;
const measured = new WeakSet<Element>();
/** A scroll this recent means the reader is moving: frames are theirs. */
const QUIET_MS = 200;
const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/** The page got another width or type size: every remembered height is out of date. */
export function forgetHeights(body: HTMLElement): void {
  body.classList.remove('mf-settled');
  for (const el of body.children) measured.delete(el);
}

/** Lay out the blocks not measured yet, a few per frame, while `still` holds. */
export async function settleHeights(body: HTMLElement, still: () => boolean): Promise<void> {
  if (typeof requestAnimationFrame !== 'function' || body.classList.contains('mf-settled')) return;
  const todo = [...body.children].filter((el) => !measured.has(el));
  const scroller = body.closest('.mf-preview');
  let moved = -QUIET_MS;
  const onScroll = () => (moved = performance.now());
  scroller?.addEventListener('scroll', onScroll, { passive: true });
  // From one frame callback to the next: what is marked in one is laid out, and its size remembered, before the other.
  await frame();
  // One turn more than there are blocks to measure: the last one lays out the whole page, also in a quiet moment.
  for (let i = 0; still(); ) {
    if (performance.now() - moved < QUIET_MS) {
      await new Promise((done) => setTimeout(done, QUIET_MS));
      await frame();
      continue;
    }
    if (i >= todo.length) {
      body.classList.add('mf-settled');
      break;
    }
    const batch = todo.slice(i, i + PER_FRAME);
    batch.forEach((el) => el.classList.add('mf-measure'));
    await frame();
    batch.forEach((el) => {
      el.classList.remove('mf-measure');
      if (!el.classList.length) el.removeAttribute('class');
      measured.add(el);
    });
    i += PER_FRAME;
  }
  scroller?.removeEventListener('scroll', onScroll);
}

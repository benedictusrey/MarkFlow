import { expect, it } from 'vitest';
import { forgetHeights, settleHeights } from './settle';

const page = (n: number) => {
  const el = document.createElement('article');
  el.innerHTML = '<p>x</p>'.repeat(n);
  return el;
};

it('lays every block out once, a few at a time, and leaves the page as it was', async () => {
  const body = page(100);
  let most = 0;
  let marked = 0;
  const watch = new MutationObserver((l) => (marked += l.filter((m) => (m.target as Element).classList.contains('mf-measure')).length));
  watch.observe(body, { subtree: true, attributes: true });
  const done = settleHeights(body, () => true);
  await new Promise((r) => requestAnimationFrame(r));
  most = body.querySelectorAll('.mf-measure').length;
  await done;
  expect(most).toBeGreaterThan(0);
  expect(most).toBeLessThan(100);
  expect(body.innerHTML).toBe('<p>x</p>'.repeat(100));

  marked = 0;
  await settleHeights(body, () => true);
  expect(marked).toBe(0);
  forgetHeights(body);
  const again = settleHeights(body, () => true);
  await new Promise((r) => requestAnimationFrame(r));
  expect(body.querySelectorAll('.mf-measure').length).toBeGreaterThan(0);
  await again;
  watch.disconnect();
});

it('stops when the page has moved on', async () => {
  const body = page(100);
  let on = true;
  const done = settleHeights(body, () => on);
  on = false;
  await done;
  expect(body.querySelectorAll('.mf-measure')).toHaveLength(0);
});

it('leaves the frames to the reader while they scroll', async () => {
  const pane = document.createElement('div');
  pane.className = 'mf-preview';
  const body = page(40);
  pane.append(body);
  const done = settleHeights(body, () => true);
  pane.dispatchEvent(new Event('scroll'));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  expect(body.querySelectorAll('.mf-measure')).toHaveLength(0);
  await done;
  expect(body.innerHTML).toBe('<p>x</p>'.repeat(40));
});

it('keeps the whole page laid out once every height is known, until the page changes size', async () => {
  const body = page(60);
  let on = true;
  const cut = settleHeights(body, () => on);
  on = false;
  await cut;
  expect(body.classList.contains('mf-settled')).toBe(false);

  await settleHeights(body, () => true);
  expect(body.classList.contains('mf-settled')).toBe(true);
  forgetHeights(body);
  expect(body.classList.contains('mf-settled')).toBe(false);
});

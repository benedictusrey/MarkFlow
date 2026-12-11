import { browser, expect } from '@wdio/globals';

describe('boot', () => {
  it('opens a window titled "Untitled — MarkFlow"', async () => {
    await browser.waitUntil(async () => (await browser.getTitle()) === 'Untitled — MarkFlow', {
      timeoutMsg: 'window title never became "Untitled — MarkFlow"',
    });
    expect(await browser.getTitle()).toBe('Untitled — MarkFlow');
  });

  it('focuses the document area on load', async () => {
    const focusedRole = await browser.execute(() => document.activeElement?.getAttribute('role') ?? null);
    expect(focusedRole).toBe('textbox');
  });
});

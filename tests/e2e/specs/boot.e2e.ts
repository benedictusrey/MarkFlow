import { browser, expect } from '@wdio/globals';

describe('boot', () => {
  it('opens a window titled "Untitled — MarkFlow"', async () => {
    await browser.waitUntil(async () => (await browser.getTitle()) === 'Untitled — MarkFlow', {
      timeoutMsg: 'window title never became "Untitled — MarkFlow"',
    });
    expect(await browser.getTitle()).toBe('Untitled — MarkFlow');
  });

  it('focuses the document area on load', async () => {
    // The document surface is CodeMirror's content element (a textbox) labelled "Document".
    const focused = await browser.execute(() => {
      const el = document.activeElement;
      return el ? `${el.tagName.toLowerCase()}.${el.classList.contains('cm-content') ? 'cm-content' : '?'}:${el.getAttribute('aria-label')}` : null;
    });
    expect(focused).toBe('div.cm-content:Document');
  });
});

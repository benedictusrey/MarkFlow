import { describe, expect, it, vi } from 'vitest';
import { routeLink } from './links';

function setup(href: string, baseDir: string | null = 'C:\\docs\\notes') {
  const root = document.createElement('div');
  root.innerHTML = `<h2 id="my-section">S</h2><a href="${href}"><b>link</b></a>`;
  document.body.append(root);
  const deps = { scrollToId: vi.fn(), openDocument: vi.fn(), openExternal: vi.fn() };
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
  const target = root.querySelector('b')!;
  const result = routeLink(ev, target, root, baseDir, deps);
  return { deps, ev, result };
}

describe('routeLink', () => {
  it('scrolls to a heading for in-page links', () => {
    const { deps, ev } = setup('#my-section');
    expect(deps.scrollToId).toHaveBeenCalledWith('my-section');
    expect(ev.defaultPrevented).toBe(true);
  });

  it('decodes the fragment', () => {
    const { deps } = setup('#caf%C3%A9');
    expect(deps.scrollToId).toHaveBeenCalledWith('café');
  });

  it('opens relative Markdown links as tabs, relative to the document folder', () => {
    expect(setup('other.md').deps.openDocument).toHaveBeenCalledWith('C:\\docs\\notes\\other.md');
    expect(setup('../up.markdown#part').deps.openDocument).toHaveBeenCalledWith('C:\\docs\\up.markdown');
    expect(setup('sub/a%20b.MD').deps.openDocument).toHaveBeenCalledWith('C:\\docs\\notes\\sub\\a b.MD');
    // The characters a link must escape (what the completions write): # would start a fragment, % an escape.
    expect(setup('a%23b.md').deps.openDocument).toHaveBeenCalledWith('C:\\docs\\notes\\a#b.md');
    expect(setup('100%25.md#top').deps.openDocument).toHaveBeenCalledWith('C:\\docs\\notes\\100%.md');
    expect(setup('x%3Cy%3E.md').deps.openDocument).toHaveBeenCalledWith('C:\\docs\\notes\\x<y>.md');
  });

  it('hands http, https and mailto links to the system', () => {
    for (const url of ['https://example.com/a', 'http://example.com', 'mailto:a@b.co']) {
      const { deps, ev } = setup(url);
      expect(deps.openExternal).toHaveBeenCalledWith(url);
      expect(ev.defaultPrevented).toBe(true);
    }
  });

  it('ignores everything else but still stops the webview from navigating', () => {
    for (const href of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'file:///C:/x.md', 'data:text/html,x', 'ftp://x/a.md', 'notes.txt', 'ms-settings:']) {
      const { deps, ev } = setup(href);
      expect(deps.scrollToId).not.toHaveBeenCalled();
      expect(deps.openDocument).not.toHaveBeenCalled();
      expect(deps.openExternal).not.toHaveBeenCalled();
      expect(ev.defaultPrevented, href).toBe(true);
    }
  });

  it('does not open a relative .md link in a document with no folder', () => {
    const { deps } = setup('other.md', null);
    expect(deps.openDocument).not.toHaveBeenCalled();
  });

  it('ignores clicks outside links', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>text</p>';
    const ev = new MouseEvent('click', { cancelable: true });
    const deps = { scrollToId: vi.fn(), openDocument: vi.fn(), openExternal: vi.fn() };
    expect(routeLink(ev, root.firstElementChild!, root, null, deps)).toBe(false);
    expect(ev.defaultPrevented).toBe(false);
  });
});

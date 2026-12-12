import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', async (orig) => ({
  ...(await orig<typeof import('@tauri-apps/api/core')>()),
  convertFileSrc: (p: string) => `asset://${p.replace(/\\/g, '/')}`,
}));

import { prepareFragment, prepareHtml, remoteImageFor } from './prepare';
import type { RenderOut } from '../ipc/api';

const out = (html: string): RenderOut => ({ html, headings: [], hasMath: false, hasMermaid: false, frontMatter: null });

describe('prepareHtml remote images', () => {
  const html = '<p><img src="https://example.com/a.png" alt="A diagram"> <img src="local.png" alt="Local"> <img src="data:image/png;base64,AA" alt="Inline"></p>';

  it('leaves remote images alone while the setting is on', () => {
    expect(prepareHtml(out(html), 'C:\\docs')).toContain('src="https://example.com/a.png"');
  });

  it('replaces a remote image by a placeholder with its alt text and a Load image button when the setting is off', () => {
    const tpl = document.createElement('template');
    tpl.innerHTML = prepareHtml(out(html), 'C:\\docs', { remoteImages: false });
    const hold = tpl.content.querySelector('.mf-remote-image')!;
    expect(hold).not.toBeNull();
    expect(hold.getAttribute('data-src')).toBeNull();
    expect(remoteImageFor(hold)).toEqual({ src: 'https://example.com/a.png', alt: 'A diagram' });
    expect(remoteImageFor(document.createElement('span'))).toBeNull();
    expect(hold.textContent).toContain('A diagram');
    expect(hold.querySelector('button.mf-load-image')?.textContent).toBe('Load image');
    // Nothing remote is requested, but local and inline images stay.
    expect([...tpl.content.querySelectorAll('img')].map((i) => i.getAttribute('alt'))).toEqual(['Local', 'Inline']);
  });

  it('keeps an image the reader chose to load this session', () => {
    const tpl = document.createElement('template');
    tpl.innerHTML = prepareHtml(out(html), 'C:\\docs', { remoteImages: false, loaded: new Set(['https://example.com/a.png']) });
    expect(tpl.content.querySelector('.mf-remote-image')).toBeNull();
    expect(tpl.content.querySelector('img[alt="A diagram"]')).not.toBeNull();
  });
});

describe('prepareFragment', () => {
  it('gives the same page as prepareHtml, as nodes ready to insert', () => {
    const html = '<h1>T</h1><p><img src="local.png" alt="L"> <img src="https://example.com/a.png" alt="R"></p>';
    const opts = { remoteImages: false };
    const f = prepareFragment({ ...out(html), frontMatter: { kind: 'yaml', entries: [['title', 'x']], raw: 'title: x' } }, 'C:\\docs', opts);
    expect(f).toBeInstanceOf(DocumentFragment);
    const t = document.createElement('template');
    t.content.append(f);
    expect(t.innerHTML).toBe(prepareHtml({ ...out(html), frontMatter: { kind: 'yaml', entries: [['title', 'x']], raw: 'title: x' } }, 'C:\\docs', opts));
  });
});

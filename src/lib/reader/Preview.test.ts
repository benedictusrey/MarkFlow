import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';

const h = vi.hoisted(() => ({
  render: vi.fn(),
  openExternal: vi.fn(),
  katexLoaded: vi.fn(),
  mermaidLoaded: vi.fn(),
  renderMath: vi.fn((src: string) => `<span class="katex">${src}</span>`),
  renderMermaid: vi.fn(async (_id: string, src: string) => `<svg data-src="${src}"></svg>`),
}));

vi.mock('../ipc/api', async (orig) => ({
  ...(await orig<typeof import('../ipc/api')>()),
  renderMarkdown: h.render,
  openExternal: h.openExternal,
}));
vi.mock('./lazy/katex', () => {
  h.katexLoaded();
  return { renderMath: h.renderMath };
});
vi.mock('./lazy/mermaid', () => {
  h.mermaidLoaded();
  return { renderMermaid: h.renderMermaid };
});
vi.mock('@tauri-apps/api/core', async (orig) => ({
  ...(await orig<typeof import('@tauri-apps/api/core')>()),
  convertFileSrc: (p: string) => `asset://${p.replace(/\\/g, '/')}`,
}));

import Preview, { forgetRender } from './Preview.svelte';
import { documents } from '../state/documents.svelte';
import { defaultSettings, settings } from '../state/settings.svelte';
import type { RenderOut } from '../ipc/api';
import { themeState } from '../theme/sync.svelte';

const out = (html: string, extra: Partial<RenderOut> = {}): RenderOut => ({ html, headings: [], hasMath: false, hasMermaid: false, frontMatter: null, ...extra });
const body = () => document.querySelector('.mf-prose') as HTMLElement;
const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    await tick();
  }
};

beforeEach(() => {
  h.render.mockReset();
  forgetRender();
  h.openExternal.mockReset().mockResolvedValue(undefined);
  h.renderMath.mockClear();
  h.renderMermaid.mockClear();
  // The loaded counters are never reset: a module imported eagerly would already be counted when the first test runs.
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Preview', () => {
  it('renders straight away on mount, then 150 ms after the last change', async () => {
    vi.useFakeTimers();
    h.render.mockImplementation(async (t: string) => out(`<p>${t}</p>`));
    const { rerender } = render(Preview, { text: 'one', path: null, docId: 'a' });
    await vi.advanceTimersByTimeAsync(0);
    expect(body().textContent).toBe('one');
    expect(h.render).toHaveBeenCalledTimes(1);

    await rerender({ text: 'two', path: null, docId: 'a' });
    await vi.advanceTimersByTimeAsync(100);
    await rerender({ text: 'three', path: null, docId: 'a' });
    await vi.advanceTimersByTimeAsync(100);
    expect(h.render).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60);
    expect(h.render).toHaveBeenCalledTimes(2);
    expect(h.render.mock.calls[1]![0]).toBe('three');
    expect(body().textContent).toBe('three');
  });

  it('drops a response that arrives after a newer one', async () => {
    vi.useFakeTimers();
    const pending: Array<(o: RenderOut) => void> = [];
    h.render.mockImplementation(() => new Promise<RenderOut>((r) => pending.push(r)));
    const { rerender } = render(Preview, { text: 'old', path: null, docId: 'a' });
    await vi.advanceTimersByTimeAsync(0);
    await rerender({ text: 'new', path: null, docId: 'a' });
    await vi.advanceTimersByTimeAsync(200);
    expect(pending).toHaveLength(2);
    pending[1]!(out('<p>new</p>'));
    await vi.advanceTimersByTimeAsync(0);
    pending[0]!(out('<p>old</p>'));
    await vi.advanceTimersByTimeAsync(0);
    expect(body().textContent).toBe('new');
  });

  it('does not patch a response for the previous document into the new one', async () => {
    vi.useFakeTimers();
    const pending: Array<(o: RenderOut) => void> = [];
    h.render.mockImplementation(() => new Promise<RenderOut>((r) => pending.push(r)));
    const { rerender } = render(Preview, { text: 'a', path: null, docId: 'A' });
    await vi.advanceTimersByTimeAsync(0);
    expect(pending).toHaveLength(1);
    // Switch to B, and let A's answer land before B's own render has started.
    await rerender({ text: 'other', path: null, docId: 'B' });
    pending[0]!(out('<p>stale A</p>'));
    await Promise.resolve();
    await Promise.resolve();
    expect(body().textContent).toBe('');
    await vi.advanceTimersByTimeAsync(0);
    expect(pending).toHaveLength(2);
    pending[1]!(out('<p>B text</p>'));
    await vi.advanceTimersByTimeAsync(0);
    expect(body().textContent).toBe('B text');
  });

  it('a text change invalidates the render already in flight', async () => {
    vi.useFakeTimers();
    const pending: Array<(o: RenderOut) => void> = [];
    h.render.mockImplementation(() => new Promise<RenderOut>((r) => pending.push(r)));
    const { rerender } = render(Preview, { text: 'a', path: null, docId: 'A' });
    await vi.advanceTimersByTimeAsync(0);
    await rerender({ text: 'b', path: null, docId: 'A' });
    // The old request answers before the 150 ms pause is over.
    pending[0]!(out('<p>old</p>'));
    await vi.advanceTimersByTimeAsync(10);
    expect(body().textContent).toBe('');
  });

  it('switching document renders immediately', async () => {
    vi.useFakeTimers();
    h.render.mockImplementation(async (t: string) => out(`<p>${t}</p>`));
    const { rerender } = render(Preview, { text: 'a', path: null, docId: 'a' });
    await vi.advanceTimersByTimeAsync(0);
    await rerender({ text: 'b', path: null, docId: 'b' });
    await vi.advanceTimersByTimeAsync(0);
    expect(body().textContent).toBe('b');
  });

  it('keeps an expanded <details> open across a re-render', async () => {
    h.render.mockImplementation(async (t: string) => out(`<details><summary>S</summary><p>${t}</p></details>`));
    const { rerender } = render(Preview, { text: 'a', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().querySelector('details')).not.toBeNull());
    const d = body().querySelector('details')!;
    d.open = true;
    await rerender({ text: 'b', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().textContent).toContain('b'));
    expect(body().querySelector('details')).toBe(d);
    expect(d.open).toBe(true);
  });

  it('does not request Mermaid or KaTeX for a document that has neither', async () => {
    h.render.mockResolvedValue(out('<p>plain</p><pre><code class="language-text">x</code></pre>'));
    render(Preview, { text: 'plain', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().textContent).toContain('plain'));
    await settle();
    expect(h.mermaidLoaded).not.toHaveBeenCalled();
    expect(h.katexLoaded).not.toHaveBeenCalled();
  });

  it('loads KaTeX only for math and renders each node once while its source is unchanged', async () => {
    let n = 0;
    h.render.mockImplementation(async () => {
      n++;
      return out(`<p>para ${n}</p><p><span data-math-style="inline">a^2</span></p><div><span data-math-style="display">b^2</span></div>`, { hasMath: true });
    });
    const { rerender } = render(Preview, { text: 'a', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().querySelectorAll('.katex')).toHaveLength(2));
    expect(h.katexLoaded).toHaveBeenCalledTimes(1);
    expect(h.mermaidLoaded).not.toHaveBeenCalled();
    expect(h.renderMath).toHaveBeenCalledTimes(2);
    const node = body().querySelector('.katex')!;

    await rerender({ text: 'b', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().textContent).toContain('para 2'));
    await settle();
    expect(h.renderMath).toHaveBeenCalledTimes(2);
    expect(body().querySelector('.katex')).toBe(node);
  });

  it('renders a changed math node again', async () => {
    let src = 'a';
    h.render.mockImplementation(async () => out(`<p><span data-math-style="inline">${src}</span></p>`, { hasMath: true }));
    const { rerender } = render(Preview, { text: '1', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().querySelector('.katex')?.textContent).toBe('a'));
    src = 'b';
    await rerender({ text: '2', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().querySelector('.katex')?.textContent).toBe('b'));
    expect(h.renderMath).toHaveBeenCalledTimes(2);
  });

  it('imports Mermaid for a mermaid fence, renders it once, and shows the source when it fails', async () => {
    let n = 0;
    h.render.mockImplementation(async () => {
      n++;
      return out(`<p>v${n}</p><pre data-sourcepos="1:1-3:3"><code class="language-mermaid">graph TD; A--&gt;B</code></pre>`, { hasMermaid: true });
    });
    const { rerender } = render(Preview, { text: 'a', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().querySelector('svg')).not.toBeNull());
    expect(h.mermaidLoaded).toHaveBeenCalledTimes(1);
    expect(h.renderMermaid).toHaveBeenCalledTimes(1);
    expect(h.renderMermaid.mock.calls[0]![1]).toBe('graph TD; A-->B');
    await rerender({ text: 'b', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().textContent).toContain('v2'));
    await settle();
    expect(h.renderMermaid).toHaveBeenCalledTimes(1);

    h.renderMermaid.mockRejectedValueOnce(new Error('Parse error'));
    h.render.mockResolvedValue(out('<pre><code class="language-mermaid">oops</code></pre>', { hasMermaid: true }));
    await rerender({ text: 'c', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().querySelector('.mf-render-error')).not.toBeNull());
    expect(body().querySelector('.mf-render-error')!.textContent).toContain('oops');
  });

  it('rewrites relative image paths through the asset protocol before they reach the DOM', async () => {
    h.render.mockResolvedValue(out('<p><img src="img/a b.png" alt="A"><img src="https://e.com/x.png" alt="R"><img src="data:image/png;base64,AA" alt="D"></p>'));
    render(Preview, { text: 'x', path: 'C:\\docs\\notes\\n.md', docId: 'a' });
    await vi.waitFor(() => expect(body().querySelectorAll('img')).toHaveLength(3));
    const srcs = [...body().querySelectorAll('img')].map((i) => i.getAttribute('src'));
    expect(srcs[0]).toBe('asset://C:/docs/notes/img/a b.png');
    expect(srcs[1]).toBe('https://e.com/x.png');
    expect(srcs[2]).toBe('data:image/png;base64,AA');
  });

  it('shows front matter as an open properties card above the body', async () => {
    h.render.mockResolvedValue(out('<p>Body</p>', { frontMatter: { kind: 'yaml', entries: [['title', '<b>Hi</b>']], raw: 'title: <b>Hi</b>' } }));
    render(Preview, { text: 'x', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().querySelector('details.mf-props')).not.toBeNull());
    const card = body().querySelector('details.mf-props') as HTMLDetailsElement;
    expect(card.open).toBe(true);
    expect(card.querySelector('dt')!.textContent).toBe('title');
    expect(card.querySelector('dd')!.textContent).toBe('<b>Hi</b>');
    expect(card.querySelector('b')).toBeNull();
    expect(card.nextElementSibling!.textContent).toBe('Body');
  });

  it('shows raw front matter when it has no simple entries', async () => {
    h.render.mockResolvedValue(out('<p>Body</p>', { frontMatter: { kind: 'yaml', entries: [], raw: 'a:\n  b: 1' } }));
    render(Preview, { text: 'x', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().querySelector('details.mf-props pre')).not.toBeNull());
    expect(body().querySelector('details.mf-props pre')!.textContent).toBe('a:\n  b: 1');
  });

  it('highlights code blocks with the language parser and leaves unknown languages plain', async () => {
    h.render.mockResolvedValue(
      out('<pre><code class="language-javascript">const a = 1;</code></pre><pre><code class="language-nonsense">const b</code></pre><pre><code>no lang</code></pre>'),
    );
    render(Preview, { text: 'x', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().querySelector('.tok-keyword')).not.toBeNull(), { timeout: 5000 });
    const codes = body().querySelectorAll('code');
    expect(codes[0]!.textContent).toBe('const a = 1;');
    expect(codes[1]!.querySelector('span')).toBeNull();
    expect(codes[1]!.textContent).toBe('const b');
    expect(codes[2]!.textContent).toBe('no lang');
  });

  it('routes link clicks', async () => {
    h.render.mockResolvedValue(
      out(
        '<h2 id="sec">Sec</h2><p><a href="#sec">a</a> <a href="notes/b.md">b</a> <a href="https://example.com">c</a> <a href="javascript:alert(1)">d</a></p>',
      ),
    );
    const open = vi.spyOn(documents, 'open').mockResolvedValue(null);
    render(Preview, { text: 'x', path: 'C:\\docs\\n.md', docId: 'a' });
    await vi.waitFor(() => expect(body().querySelector('a')).not.toBeNull());
    const scroll = vi.fn();
    (body().querySelector('#sec') as HTMLElement).scrollIntoView = scroll;
    const links = body().querySelectorAll('a');
    links[0]!.click();
    expect(scroll).toHaveBeenCalledTimes(1);
    links[1]!.click();
    expect(open).toHaveBeenCalledWith('C:\\docs\\notes\\b.md');
    links[2]!.click();
    expect(h.openExternal).toHaveBeenCalledWith('https://example.com');
    links[3]!.click();
    expect(h.openExternal).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    open.mockRestore();
  });

  it('is read-only', async () => {
    h.render.mockResolvedValue(out('<p>x</p>'));
    render(Preview, { text: 'x', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().textContent).toBe('x'));
    expect(document.querySelector('[contenteditable]')).toBeNull();
    expect(document.querySelector('.mf-preview')!.getAttribute('contenteditable')).toBeNull();
  });

  it('shows a calm panel instead of rendering a document over 5 MB, until asked', async () => {
    vi.useFakeTimers();
    h.render.mockImplementation(async (t: string) => out(`<p>${t.length}</p>`));
    const big = 'a'.repeat(5_000_001);
    const { rerender } = render(Preview, { text: big, path: null, docId: 'big' });
    await vi.advanceTimersByTimeAsync(500);
    expect(h.render).not.toHaveBeenCalled();
    const panel = document.querySelector('.large')!;
    expect(panel.textContent).toContain('This document is large. Rendering the preview may take a moment.');
    const button = panel.querySelector('button') as HTMLButtonElement;
    expect(button.textContent).toBe('Render preview');

    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.render).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.large')).toBeNull();
    expect(body().textContent).toBe('5000001');

    // After that it follows changes with the normal pause.
    await rerender({ text: big + 'b', path: null, docId: 'big' });
    await vi.advanceTimersByTimeAsync(100);
    expect(h.render).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60);
    expect(h.render).toHaveBeenCalledTimes(2);
  });

  it('paints a render it already has at once, without asking Rust again', async () => {
    h.render.mockResolvedValue(out('<p>cached</p>'));
    const first = render(Preview, { text: 'same text', path: null, docId: 'c' });
    await vi.waitFor(() => expect(body().textContent).toBe('cached'));
    first.unmount();
    expect(h.render).toHaveBeenCalledTimes(1);

    render(Preview, { text: 'same text', path: null, docId: 'c' });
    await tick();
    // No wait on IPC: the first patch lands in the same task as the mount.
    expect(body().textContent).toBe('cached');
    expect(h.render).toHaveBeenCalledTimes(1);
  });

  it('paints the page before drawing math, diagrams and code: they wait for the frame after the first patch', async () => {
    h.render.mockResolvedValue(out('<p><span data-math-style="inline">a</span></p>', { hasMath: true }));
    const first = render(Preview, { text: 'math', path: null, docId: 'paint' });
    await vi.waitFor(() => expect(body().querySelector('.katex')).not.toBeNull());
    first.unmount();
    h.renderMath.mockClear();

    // Switching back: the kept render goes in at once, the math only after a paint.
    render(Preview, { text: 'math', path: null, docId: 'paint' });
    await tick();
    await settle();
    expect(body().textContent).toBe('a');
    expect(h.renderMath).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(body().querySelector('.katex')).not.toBeNull());
    expect(h.renderMath).toHaveBeenCalledTimes(1);
  });

  it('announces every patch so the shell can restore the reading position', async () => {
    h.render.mockResolvedValue(out('<p>x</p>'));
    const seen = vi.fn();
    document.addEventListener('mf-patched', seen);
    render(Preview, { text: 'x', path: null, docId: 'p' });
    await vi.waitFor(() => expect(seen).toHaveBeenCalled());
    expect(seen.mock.calls[0]![0].detail).toEqual({ enhanced: false, chunk: false });
    document.removeEventListener('mf-patched', seen);
  });

  it('shows the previous render of the same document at once while the new one is made', async () => {
    h.render.mockResolvedValueOnce(out('<p>old</p>'));
    const first = render(Preview, { text: 'one', path: null, docId: 'd' });
    await vi.waitFor(() => expect(body().textContent).toBe('old'));
    first.unmount();

    let answer!: (o: RenderOut) => void;
    h.render.mockImplementationOnce(() => new Promise<RenderOut>((r) => (answer = r)));
    render(Preview, { text: 'one, edited', path: null, docId: 'd' });
    await tick();
    // The stale page is there before Rust has answered.
    expect(body().textContent).toBe('old');
    answer(out('<p>new</p>'));
    await vi.waitFor(() => expect(body().textContent).toBe('new'));
  });

  it('a new render that comes back before the stand-in was painted waits for that paint', async () => {
    h.render.mockResolvedValueOnce(out('<p>old</p>'));
    const first = render(Preview, { text: 'one', path: null, docId: 'race' });
    await vi.waitFor(() => expect(body().textContent).toBe('old'));
    first.unmount();
    h.render.mockResolvedValueOnce(out('<p>new</p>'));
    render(Preview, { text: 'one, edited', path: null, docId: 'race' });
    await tick();
    await settle();
    // Rust has answered, but the frame showing the stand-in comes first.
    expect(body().textContent).toBe('old');
    await vi.waitFor(() => expect(body().textContent).toBe('new'));
  });

  it('never shows another document\'s render as a stand-in', async () => {
    h.render.mockResolvedValueOnce(out('<p>of a</p>'));
    const first = render(Preview, { text: 'one', path: null, docId: 'a' });
    await vi.waitFor(() => expect(body().textContent).toBe('of a'));
    first.unmount();
    h.render.mockImplementationOnce(() => new Promise<RenderOut>(() => {}));
    render(Preview, { text: 'one', path: null, docId: 'b' });
    await tick();
    expect(body().textContent).toBe('');
  });

  it('calls onpatched for the first patch of a mount, even when it happens in that very task', async () => {
    h.render.mockResolvedValue(out('<p>x</p>'));
    const first = render(Preview, { text: 'same', path: null, docId: 'p' });
    await vi.waitFor(() => expect(body().textContent).toBe('x'));
    first.unmount();
    const seen = vi.fn();
    render(Preview, { text: 'same', path: null, docId: 'p', onpatched: seen });
    await tick();
    expect(seen).toHaveBeenCalledWith(false, body(), false);
  });

  it('tells the shell when a large document is held back and when the reader asks for it', async () => {
    h.render.mockResolvedValue(out('<p>big</p>'));
    const ongated = vi.fn();
    const onreveal = vi.fn();
    render(Preview, { text: 'a'.repeat(5_000_001), path: null, docId: 'big2', ongated, onreveal });
    await tick();
    expect(ongated).toHaveBeenCalled();
    expect(onreveal).not.toHaveBeenCalled();
    (document.querySelector('.large button') as HTMLButtonElement).click();
    expect(onreveal).toHaveBeenCalledTimes(1);
  });
});

describe('Preview remote images', () => {
  const html = '<p><img src="https://example.com/a.png" alt="A diagram"> and <img src="https://example.com/b.png" alt="Second"></p>';
  afterEach(() => Object.assign(settings, defaultSettings()));

  it('loads remote images by default', async () => {
    h.render.mockResolvedValue(out(html));
    render(Preview, { text: 'x', path: null, docId: 'img1' });
    await settle();
    expect(body().querySelectorAll('img')).toHaveLength(2);
    expect(body().querySelector('.mf-remote-image')).toBeNull();
  });

  it('shows the alt text and a Load image button instead when the setting is off, and fetches nothing', async () => {
    settings.preview.remoteImages = false;
    h.render.mockResolvedValue(out(html));
    render(Preview, { text: 'x', path: null, docId: 'img2' });
    await settle();
    expect(body().querySelectorAll('img')).toHaveLength(0);
    const holds = [...body().querySelectorAll('.mf-remote-image')];
    expect(holds.map((n) => n.querySelector('.mf-remote-alt')?.textContent)).toEqual(['A diagram', 'Second']);
    expect(holds[0]!.querySelector('button')?.textContent).toBe('Load image');
  });

  it('Load image loads that one image and no other, and it stays loaded when the page is drawn again', async () => {
    settings.preview.remoteImages = false;
    h.render.mockImplementation(async (t: string) => out(html + `<p>${t}</p>`));
    const { rerender } = render(Preview, { text: 'x', path: null, docId: 'img3' });
    await settle();
    (body().querySelector('.mf-remote-image button') as HTMLButtonElement).click();
    expect([...body().querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual(['https://example.com/a.png']);
    expect(body().querySelectorAll('.mf-remote-image')).toHaveLength(1);
    await rerender({ text: 'y', path: null, docId: 'img3' });
    await new Promise((r) => setTimeout(r, 200));
    await settle();
    expect([...body().querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual(['https://example.com/a.png']);
    expect(body().querySelectorAll('.mf-remote-image')).toHaveLength(1);
  });

  it('ignores a Load image look-alike that the document supplies', async () => {
    settings.preview.remoteImages = false;
    h.render.mockResolvedValue(
      out(`<div class="mf-remote-image" data-src="https://evil.example/x.png" data-alt="x"><p class="mf-load-image">Load image</p></div>`),
    );
    render(Preview, { text: 'x', path: null, docId: 'img5' });
    await settle();
    (body().querySelector('.mf-load-image') as HTMLElement).click();
    expect(body().querySelectorAll('img')).toHaveLength(0);
    expect(body().querySelector('.mf-remote-image')).not.toBeNull();
  });

  it('draws the page again when the setting changes', async () => {
    h.render.mockResolvedValue(out(html));
    render(Preview, { text: 'x', path: null, docId: 'img4' });
    await settle();
    expect(body().querySelectorAll('img')).toHaveLength(2);
    settings.preview.remoteImages = false;
    await new Promise((r) => setTimeout(r, 200));
    await settle();
    expect(body().querySelectorAll('.mf-remote-image')).toHaveLength(2);
  });
});

describe('Preview and themes', () => {
  it('draws the diagrams again when the theme changes, from the same source', async () => {
    h.render.mockResolvedValue(out('<pre data-sourcepos="1:1-3:3"><code class="language-mermaid">graph TD; A--&gt;B</code></pre>', { hasMermaid: true }));
    render(Preview, { text: 'a', path: null, docId: 'theme' });
    await vi.waitFor(() => expect(body().querySelector('svg')).not.toBeNull());
    expect(h.renderMermaid).toHaveBeenCalledTimes(1);
    themeState.rev++;
    await vi.waitFor(() => expect(h.renderMermaid).toHaveBeenCalledTimes(2));
    expect(h.renderMermaid.mock.calls[1]![1]).toBe('graph TD; A-->B');
    await settle();
    expect(body().querySelectorAll('svg')).toHaveLength(1);
  });
  it('drops a diagram that finished drawing after a newer theme change', async () => {
    h.render.mockResolvedValue(out('<pre data-sourcepos="1:1-3:3"><code class="language-mermaid">graph TD; A--&gt;B</code></pre>', { hasMermaid: true }));
    render(Preview, { text: 'a', path: null, docId: 'race' });
    await vi.waitFor(() => expect(body().querySelector('svg')).not.toBeNull());
    const gates: Array<(svg: string) => void> = [];
    h.renderMermaid.mockImplementation(() => new Promise<string>((res) => gates.push(res)));
    themeState.rev++;
    await vi.waitFor(() => expect(gates).toHaveLength(1));
    themeState.rev++;
    await vi.waitFor(() => expect(gates).toHaveLength(2));
    // The newer draw comes back first; the older one limps in afterwards and must not replace it.
    gates[1]!('<svg data-rev="new"></svg>');
    await vi.waitFor(() => expect(body().querySelector('svg')?.getAttribute('data-rev')).toBe('new'));
    gates[0]!('<svg data-rev="old"></svg>');
    await settle();
    expect(body().querySelector('svg')?.getAttribute('data-rev')).toBe('new');
    h.renderMermaid.mockImplementation(async (_id: string, src: string) => `<svg data-src="${src}"></svg>`);
  });
  it('does not wake Mermaid for a document without diagrams', async () => {
    h.render.mockResolvedValue(out('<p>plain</p>'));
    render(Preview, { text: 'a', path: null, docId: 'plain' });
    await vi.waitFor(() => expect(body().textContent).toBe('plain'));
    themeState.rev++;
    await settle();
    expect(h.renderMermaid).not.toHaveBeenCalled();
  });
});

describe('Preview of a long document (windowed, R139)', () => {
  const long = (n: number) =>
    Array.from({ length: n }, (_, i) => `<p data-sourcepos="${i + 1}:1-${i + 1}:9" id="p${i + 1}">${'w'.repeat(300)}</p>\n`).join('') +
    `<p data-sourcepos="${n + 1}:1-${n + 1}:5"><span data-math-style="inline">x^${n}</span></p>\n`;

  it('puts only the first chunks in the page, the rest as placeholders that keep the source lines', async () => {
    h.render.mockImplementation(async () => out(long(2000), { hasMath: true }));
    render(Preview, { text: 'long', path: null, docId: 'w' });
    await vi.waitFor(() => expect(body().querySelector('.mf-hold')).not.toBeNull());
    const all = body().querySelectorAll(':scope > p').length;
    expect(all).toBeGreaterThan(0);
    expect(all).toBeLessThan(500);
    const holds = [...body().querySelectorAll<HTMLElement>(':scope > .mf-hold')];
    expect(holds.every((el) => /^\d+:1-\d+:1$/.test(el.getAttribute('data-sourcepos') ?? ''))).toBe(true);
    // Math at the end of the document is not typeset: it is not in the page.
    await settle();
    expect(h.renderMath).not.toHaveBeenCalled();
  });

  it('puts the chunk of a source line in the page at once when scroll sync asks for it', async () => {
    h.render.mockImplementation(async () => out(long(2000)));
    render(Preview, { text: 'long2', path: null, docId: 'w2' });
    await vi.waitFor(() => expect(body().querySelector('.mf-hold')).not.toBeNull());
    expect(body().querySelector('[data-sourcepos^="1500:"]')).toBeNull();
    const { revealLine } = await import('../editor/scrollSync');
    revealLine(body(), 1500);
    expect(body().querySelector('[data-sourcepos^="1500:"]')).not.toBeNull();
    expect(body().querySelector('#p1500')).not.toBeNull();
  });

  it('a short document is put in the page whole', async () => {
    h.render.mockImplementation(async () => out(long(50)));
    render(Preview, { text: 'short', path: null, docId: 's' });
    await vi.waitFor(() => expect(body().querySelectorAll(':scope > p').length).toBe(51));
    expect(body().querySelector('.mf-hold')).toBeNull();
  });

  // I2 (24c review): patching keeps an expanded <details> open; letting its chunk go and bringing it back must too.
  it('keeps an opened <details> open when its chunk is let go and comes back', async () => {
    const html =
      '<details data-sourcepos="1:1-3:10"><summary>More</summary><p>inside</p></details>\n' +
      Array.from({ length: 2000 }, (_, i) => `<p data-sourcepos="${i + 5}:1-${i + 5}:9">${'w'.repeat(300)}</p>\n`).join('');
    h.render.mockImplementation(async () => out(html));
    render(Preview, { text: 'details', path: null, docId: 'd' });
    await vi.waitFor(() => expect(body().querySelector('details')).not.toBeNull());
    body().querySelector('details')!.open = true;

    // Scrolled far down: every chunk in the page is far above the viewport.
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const i = Number((this as HTMLElement).dataset?.mfChunk);
      return Number.isInteger(i) ? new DOMRect(0, (i - 10) * 10_000, 100, 10) : new DOMRect(0, 0, 100, 10);
    };
    try {
      document.querySelector('.mf-preview')!.dispatchEvent(new Event('scroll'));
      await vi.waitFor(() => expect(body().querySelector('details')).toBeNull(), { timeout: 2000 });
    } finally {
      Element.prototype.getBoundingClientRect = rect;
    }
    const { revealLine } = await import('../editor/scrollSync');
    revealLine(body(), 2);
    expect(body().querySelector('details')?.open).toBe(true);
  });
});

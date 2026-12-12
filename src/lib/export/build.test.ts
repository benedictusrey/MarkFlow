import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ render: vi.fn(), math: vi.fn(), mermaid: vi.fn() }));
vi.mock('../ipc/api', async (orig) => ({ ...(await orig<typeof import('../ipc/api')>()), renderMarkdown: h.render }));
vi.mock('../reader/lazy/katex', () => ({ renderMathML: h.math }));
vi.mock('../reader/lazy/mermaid', () => ({ renderMermaid: h.mermaid }));

import { buildExportBody } from './build';

const out = (html: string, frontMatter: unknown = null) => ({ html, headings: [], hasMath: html.includes('data-math-style'), hasMermaid: html.includes('language-mermaid'), frontMatter });

beforeEach(() => {
  h.render.mockReset();
  h.math.mockReset().mockImplementation((src: string, display: boolean) => `<span class="katex"><math display="${display ? 'block' : 'inline'}"><mi>${src}</mi></math></span>`);
  h.mermaid.mockReset().mockResolvedValue('<svg id="mf-x"><style>#mf-x .node rect{fill:#eee}</style><g class="node"><rect></rect></g></svg>');
});

describe('buildExportBody', () => {
  it('renders math as MathML, diagrams as inline SVG with their style sheet apart, and keeps the title', async () => {
    h.render.mockResolvedValue(out('<h1>Notes</h1><p><span data-math-style="inline">x^2</span></p><pre><code class="language-mermaid">graph TD; A--&gt;B</code></pre>'));
    const body = await buildExportBody('# Notes', 'fallback.md');
    expect(h.render).toHaveBeenCalledWith('# Notes', { sourcepos: false });
    expect(h.math).toHaveBeenCalledWith('x^2', false);
    expect(body.html).toContain('<math display="inline"><mi>x^2</mi></math>');
    expect(h.mermaid).toHaveBeenCalledWith(expect.stringMatching(/^mf-export-/), 'graph TD; A-->B', { export: true });
    expect(body.html).toContain('data-mf-kind="diagram"');
    expect(body.html).toContain('<svg id="mf-x"><g class="node">');
    expect(body.html).not.toContain('<style');
    expect(body.diagramCss).toEqual(['#mf-x .node rect{fill:#eee}']);
    expect(body.title).toBe('Notes');
    expect(body.plain).toContain('Notes');
  });

  it('uses the front matter title as a heading when there is no level 1 heading, and the file name last', async () => {
    h.render.mockResolvedValue(out('<p>Body</p>', { kind: 'yaml', entries: [['title', 'From <Front>']], raw: '' }));
    const body = await buildExportBody('x', 'doc.md');
    expect(body.html.startsWith('<h1>From &lt;Front&gt;</h1>')).toBe(true);
    expect(body.title).toBe('From <Front>');
    h.render.mockResolvedValue(out('<p>Body</p>'));
    expect((await buildExportBody('x', 'doc.md')).title).toBe('doc');
  });

  it('a diagram that does not draw stays as its source', async () => {
    h.mermaid.mockRejectedValue(new Error('parse'));
    h.render.mockResolvedValue(out('<pre><code class="language-mermaid">nope</code></pre>'));
    const body = await buildExportBody('x', 'd.md');
    expect(body.html).toContain('<code class="language-mermaid">nope</code>');
    expect(body.diagramCss).toEqual([]);
  });
});

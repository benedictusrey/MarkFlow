// What an export works from (R132): the document rendered as the preview renders it, then enhanced for a file of its
// own. Math is MathML (KaTeX `output: 'mathml'`, nothing to load), diagrams are inline SVG with SVG labels, and code
// carries the highlight classes. Mermaid writes a style sheet into each SVG; it is taken out and sent apart, so the
// backend can check it (the export allow-list keeps no `<style>`). Front matter is left out, except a title.
import { highlightToFragment } from '../reader/codeHighlight';
import { renderMarkdown } from '../ipc/api';
import { htmlToText } from '../shell/backstage/exportText';

export interface ExportBody {
  /** The enhanced HTML of the document (the backend sanitises it again). */
  html: string;
  /** The first level 1 heading, else the front matter's title, else the file name without its extension. */
  title: string;
  /** The diagrams' own style sheets. */
  diagramCss: string[];
  /** The words of the document, for a plain text clipboard fallback. */
  plain: string;
}

let diagrams = 0;

/** Math sits in a span, or in a `<code>` that is the only child of a `<pre>` (a ```math fence). */
function mathTargets(root: HTMLElement): HTMLElement[] {
  const found = new Set<HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-math-style]')) {
    const parent = el.parentElement;
    found.add(el.tagName === 'CODE' && parent?.tagName === 'PRE' && parent.childElementCount === 1 ? parent : el);
  }
  return [...found];
}

async function math(root: HTMLElement): Promise<void> {
  const targets = mathTargets(root);
  if (!targets.length) return;
  const { renderMathML } = await import('../reader/lazy/katex');
  for (const el of targets) {
    const display = el.getAttribute('data-math-style') === 'display' || !!el.querySelector('[data-math-style="display"]');
    el.innerHTML = renderMathML(el.textContent ?? '', display);
    el.setAttribute('data-mf-key', 'm');
  }
}

async function mermaid(root: HTMLElement, css: string[]): Promise<void> {
  const targets = [...root.querySelectorAll<HTMLElement>('pre > code.language-mermaid')].map((c) => c.parentElement!);
  if (!targets.length) return;
  const { renderMermaid } = await import('../reader/lazy/mermaid');
  for (const pre of targets) {
    try {
      const svg = await renderMermaid(`mf-export-${++diagrams}`, pre.textContent ?? '', { export: true });
      const tpl = document.createElement('template');
      tpl.innerHTML = svg;
      for (const style of tpl.content.querySelectorAll('style')) {
        if (style.textContent) css.push(style.textContent);
        style.remove();
      }
      pre.replaceChildren(tpl.content);
      pre.setAttribute('data-mf-kind', 'diagram');
    } catch {
      // A diagram that does not draw stays as its source.
    }
  }
}

async function code(root: HTMLElement): Promise<void> {
  const blocks = [...root.querySelectorAll<HTMLElement>('pre > code[class*="language-"]')].filter((c) => !c.classList.contains('language-mermaid') && !c.hasAttribute('data-math-style'));
  await Promise.all(
    blocks.map(async (c) => {
      const lang = /(?:^|\s)language-(\S+)/.exec(c.className)?.[1] ?? '';
      const frag = await highlightToFragment(c.textContent ?? '', lang);
      if (frag) c.replaceChildren(frag);
    }),
  );
}

const stem = (name: string): string => name.replace(/\.[^.\\/]+$/, '') || name;

/** The export body of `markdown`; `name` is the document's file name (the title of last resort). */
export async function buildExportBody(markdown: string, name: string): Promise<ExportBody> {
  const out = await renderMarkdown(markdown, { sourcepos: false });
  const root = document.createElement('div');
  root.innerHTML = out.html;
  const fmTitle = out.frontMatter?.entries.find(([k]) => k.toLowerCase() === 'title')?.[1]?.trim() ?? '';
  if (fmTitle && !root.querySelector('h1')) {
    const h1 = document.createElement('h1');
    h1.textContent = fmTitle;
    root.prepend(h1);
  }
  const plain = htmlToText(root.innerHTML);
  const diagramCss: string[] = [];
  await Promise.all([out.hasMath ? math(root) : null, out.hasMermaid ? mermaid(root, diagramCss) : null, code(root)]);
  const title = root.querySelector('h1')?.textContent?.trim() || fmTitle || stem(name);
  return { html: root.innerHTML, title, diagramCss, plain };
}

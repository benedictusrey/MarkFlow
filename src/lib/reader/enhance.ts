// After a patch: highlight code, typeset math, draw diagrams. Each node is processed once per distinct
// source (see `contentKey`), and KaTeX and Mermaid are imported only when the document needs them.
import { t } from '../i18n/t';
import { highlightToFragment } from './codeHighlight';
import { contentKey } from './patch';

export interface EnhanceFlags {
  hasMath: boolean;
  hasMermaid: boolean;
}

/** Returns false once a newer render has superseded this one. */
type Current = () => boolean;

const pending = (el: HTMLElement) => el.isConnected && !el.dataset.mfKey;

/** Math sits in a span, or in a `<code>` that is the only child of a `<pre>` (a ```math fence). */
function mathTargets(root: HTMLElement): HTMLElement[] {
  const found = new Set<HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-math-style]')) {
    const parent = el.parentElement;
    found.add(el.tagName === 'CODE' && parent?.tagName === 'PRE' && parent.childElementCount === 1 ? parent : el);
  }
  return [...found].filter(pending);
}

function failed(target: HTMLElement, source: string, message: string): void {
  const note = document.createElement('span');
  note.className = 'mf-render-note';
  note.textContent = message;
  const code = document.createElement('code');
  code.textContent = source;
  target.replaceChildren(note, code);
  target.classList.add('mf-render-error');
}

async function enhanceMath(root: HTMLElement, current: Current): Promise<void> {
  const targets = mathTargets(root);
  if (!targets.length) return;
  const { renderMath } = await import('./lazy/katex');
  for (const el of targets) {
    if (!current()) return;
    if (!pending(el)) continue;
    const key = contentKey(el)!;
    const display = el.getAttribute('data-math-style') === 'display' || !!el.querySelector('[data-math-style="display"]');
    const src = el.textContent ?? '';
    try {
      el.innerHTML = renderMath(src, display);
    } catch {
      failed(el, src, t('preview.mathError'));
    }
    el.dataset.mfKey = key;
  }
}

let diagramCount = 0;
/** The source each drawn diagram came from, so a theme change can draw it again in the new colours. */
const diagramSource = new WeakMap<HTMLElement, string>();

async function enhanceMermaid(root: HTMLElement, current: Current): Promise<void> {
  const targets = [...root.querySelectorAll<HTMLElement>('pre > code.language-mermaid')].map((c) => c.parentElement!).filter(pending);
  if (!targets.length) return;
  const { renderMermaid } = await import('./lazy/mermaid');
  for (const pre of targets) {
    if (!current()) return;
    if (!pending(pre)) continue;
    const key = contentKey(pre)!;
    const src = pre.textContent ?? '';
    try {
      const svg = await renderMermaid(`mf-diagram-${++diagramCount}`, src);
      if (!current() || !pre.isConnected || contentKey(pre) !== key) continue;
      pre.innerHTML = svg;
      pre.setAttribute('data-mf-kind', 'diagram');
      diagramSource.set(pre, src);
    } catch {
      if (!current() || !pre.isConnected || contentKey(pre) !== key) continue;
      failed(pre, src, t('preview.diagramError'));
    }
    pre.dataset.mfKey = key;
  }
}

/** Draw the diagrams on the page again, from their own source: Mermaid bakes the theme colours into the SVG. */
export async function redrawDiagrams(root: HTMLElement, current: Current): Promise<void> {
  const drawn = [...root.querySelectorAll<HTMLElement>('pre[data-mf-kind="diagram"]')].filter((pre) => diagramSource.has(pre));
  if (!drawn.length) return;
  const { renderMermaid } = await import('./lazy/mermaid');
  for (const pre of drawn) {
    if (!current()) return;
    try {
      const svg = await renderMermaid(`mf-diagram-${++diagramCount}`, diagramSource.get(pre)!);
      if (current() && pre.isConnected) pre.innerHTML = svg;
    } catch {
      // The diagram that is showing stays.
    }
  }
}

async function enhanceCode(root: HTMLElement, current: Current): Promise<void> {
  const blocks = [...root.querySelectorAll<HTMLElement>('pre > code[class*="language-"]')]
    .filter((c) => !c.classList.contains('language-mermaid') && !c.hasAttribute('data-math-style'))
    .map((c) => c.parentElement!)
    .filter((pre) => pending(pre) && pre.childElementCount === 1);
  await Promise.all(
    blocks.map(async (pre) => {
      const code = pre.firstElementChild as HTMLElement;
      const key = contentKey(pre)!;
      const lang = /(?:^|\s)language-(\S+)/.exec(code.className)?.[1] ?? '';
      const frag = await highlightToFragment(code.textContent ?? '', lang);
      // The block may have been patched or removed while the grammar loaded.
      if (!current() || !pre.isConnected || pre.dataset.mfKey || contentKey(pre) !== key) return;
      if (frag) code.replaceChildren(frag);
      pre.dataset.mfKey = key;
    }),
  );
}

export async function enhance(root: HTMLElement, flags: EnhanceFlags, current: Current): Promise<void> {
  await Promise.all([flags.hasMath ? enhanceMath(root, current) : null, flags.hasMermaid ? enhanceMermaid(root, current) : null, enhanceCode(root, current)]);
}

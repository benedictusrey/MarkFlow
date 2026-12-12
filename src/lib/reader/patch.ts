// Patches the preview DOM with idiomorph so scroll, selection, open <details> and already rendered
// math, diagrams and highlighted code survive an edit.
import { Idiomorph } from 'idiomorph';

/** 53-bit string hash (cyrb53): cheap, and a collision would need two different sources to clash. */
export function hash(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * What a node renders from: math (inline or display) and code blocks. Null for everything else. The key
 * is taken from the server's HTML, so a node that was rendered later still has the same key while its
 * source text has not changed.
 */
export function contentKey(el: Element): string | null {
  const math = el.getAttribute('data-math-style');
  if (math) return `m|${math}|${hash(el.textContent ?? '')}`;
  if (el.tagName === 'PRE' && el.childElementCount === 1 && el.firstElementChild!.tagName === 'CODE') {
    const code = el.firstElementChild!;
    const fence = code.getAttribute('data-math-style');
    if (fence) return `m|${fence}|${hash(code.textContent ?? '')}`;
    return `c|${code.className}|${hash(code.textContent ?? '')}`;
  }
  return null;
}

/** Morph the children of `container` into `content` (HTML, or nodes already parsed: then they are not parsed again). */
export function patchPreview(container: HTMLElement, content: string | DocumentFragment): void {
  // Nothing to preserve in an empty page (a fresh switch to Preview): the nodes go in as they are.
  if (!container.firstChild) {
    if (typeof content === 'string') container.innerHTML = content;
    else container.replaceChildren(content);
    return;
  }
  Idiomorph.morph(container, content, {
    morphStyle: 'innerHTML',
    callbacks: {
      // Whether a <details> is open is the reader's choice, not the document's.
      beforeAttributeUpdated: (name, el) => !(name === 'open' && el.tagName === 'DETAILS'),
      beforeNodeMorphed: (oldNode, newNode) => {
        if (oldNode.nodeType !== 1 || newNode.nodeType !== 1) return true;
        const old = oldNode as HTMLElement;
        const key = old.dataset.mfKey;
        if (!key || key !== contentKey(newNode as Element)) return true;
        // Same source: keep the rendered result, follow only the new position in the document.
        const pos = (newNode as Element).getAttribute('data-sourcepos');
        if (pos) old.setAttribute('data-sourcepos', pos);
        return false;
      },
    },
  });
}

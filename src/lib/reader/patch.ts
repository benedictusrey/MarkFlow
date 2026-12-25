// Patches the preview DOM with idiomorph so scroll, selection, open <details> and already rendered
// math, diagrams and highlighted code survive an edit.
import { Idiomorph } from 'idiomorph';
import { blocks } from './windowed';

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
  Idiomorph.morph(container, content, { morphStyle: 'innerHTML', callbacks });
}

const callbacks: NonNullable<Parameters<typeof Idiomorph.morph>[2]>['callbacks'] = {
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
};

const POS = / data-sourcepos="([^"]*)"/g;
/** More changed blocks than this and the whole page is morphed: that pairs moved blocks up, this does not. */
const FEW = 8;

let split: { html: string; pieces: string[] | null } | null = null;
/** The top-level elements of `html` as strings, or null when there is loose text between them. */
function pieces(html: string): string[] | null {
  if (split?.html === html) return split.pieces;
  const list: string[] = [];
  let from = 0;
  let loose = false;
  for (const b of blocks(html)) {
    const piece = html.slice(from, b.end).trimStart();
    loose ||= !piece.startsWith('<');
    list.push(piece);
    from = b.end;
  }
  loose ||= html.slice(from).trim() !== '';
  split = { html, pieces: loose ? null : list };
  return split.pieces;
}

/** Give `el` the source positions of `piece`, which is otherwise the same. False when they do not line up. */
function reposition(el: Element, piece: string): boolean {
  const want = [...piece.matchAll(POS)];
  const have = [...(el.hasAttribute('data-sourcepos') ? [el] : []), ...el.querySelectorAll('[data-sourcepos]')];
  if (want.length !== have.length) return false;
  have.forEach((e, i) => e.setAttribute('data-sourcepos', want[i]![1]!));
  return true;
}

/**
 * Turn the page of `before` into the page of `after` by touching only the blocks between their common start and end;
 * `lead` elements in front of the blocks are not theirs. False, with nothing changed, when that is not possible or
 * most of the page is new: morph it whole then.
 */
export function patchBlocks(container: HTMLElement, before: string, after: string, lead: number, prepare: (html: string) => DocumentFragment): boolean {
  const a = pieces(before);
  const b = pieces(after);
  if (!a || !b || container.children.length !== lead + a.length) return false;
  const min = Math.min(a.length, b.length);
  let head = 0;
  while (head < min && a[head] === b[head]) head++;
  let tail = 0;
  const same = (x: string, y: string) => x === y || x.replace(POS, '') === y.replace(POS, '');
  while (tail < min - head && same(a[a.length - 1 - tail]!, b[b.length - 1 - tail]!)) tail++;
  const gone = a.length - head - tail;
  const come = b.length - head - tail;
  if (Math.min(gone, come) > FEW) return false;
  const fresh = [...prepare(b.slice(head, head + come).join('')).children];
  if (fresh.length !== come) return false;

  const at = [...container.children].slice(lead);
  for (let i = 1; i <= tail; i++) {
    const piece = b[b.length - i]!;
    if (a[a.length - i] !== piece && !reposition(at[a.length - i]!, piece)) at[a.length - i]!.replaceWith(prepare(piece));
  }
  const next = container.children[lead + head + gone] ?? null;
  const pairs = Math.min(gone, come);
  for (let i = 0; i < pairs; i++) {
    const old = at[head + i]!;
    if (old.tagName === fresh[i]!.tagName) Idiomorph.morph(old, fresh[i]!, { morphStyle: 'outerHTML', callbacks });
    else old.replaceWith(fresh[i]!);
  }
  for (const el of at.slice(head + pairs, head + gone)) el.remove();
  for (const el of fresh.slice(pairs)) container.insertBefore(el, next);
  return true;
}

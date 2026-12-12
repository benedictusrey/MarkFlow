// Turns the backend's HTML into what gets morphed into the preview: local images resolved, front matter card on top.
import { resolveImageSrc } from '../editor/imageSrc';
import { t } from '../i18n/t';
import type { FrontMatter, RenderOut } from '../ipc/api';

function frontMatterCard(fm: FrontMatter): HTMLElement {
  const card = document.createElement('details');
  card.className = 'mf-props';
  card.open = true;
  const summary = document.createElement('summary');
  summary.textContent = t('preview.properties');
  card.append(summary);
  if (fm.entries.length) {
    const dl = document.createElement('dl');
    for (const [k, v] of fm.entries) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      dl.append(dt, dd);
    }
    card.append(dl);
  } else {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = fm.raw;
    pre.append(code);
    card.append(pre);
  }
  return card;
}

export interface PrepareOpts {
  /** Load http and https images (the default). Off: each one becomes a placeholder with a Load image button. */
  remoteImages?: boolean;
  /** Remote images the reader chose to load this session. */
  loaded?: ReadonlySet<string>;
}

const REMOTE = /^https?:/i;

// The address behind each placeholder lives here, not in the DOM: a document's own HTML cannot carry an attribute or a class
// that makes the Load image button fetch something. The DOM holds only an id this session made up.
const nonce = Math.random().toString(36).slice(2);
const held = new Map<string, { src: string; alt: string }>();
const heldIds = new Map<string, string>();

/** The image a placeholder made by `prepareHtml` stands for; null for any other element. */
export function remoteImageFor(hold: Element | null): { src: string; alt: string } | null {
  const id = hold instanceof HTMLElement && hold.classList.contains('mf-remote-image') ? hold.getAttribute('data-ph') : null;
  return (id && held.get(id)) || null;
}

/** What stands in for a remote image that is not loaded: its alt text and a button that loads that one image. */
function placeholder(src: string, alt: string): HTMLElement {
  const hold = document.createElement('span');
  hold.className = 'mf-remote-image';
  const key = `${src}\n${alt}`;
  let id = heldIds.get(key);
  if (!id) {
    id = `${nonce}-${held.size}`;
    heldIds.set(key, id);
    held.set(id, { src, alt });
  }
  hold.setAttribute('data-ph', id);
  const text = document.createElement('span');
  text.className = 'mf-remote-alt';
  text.textContent = alt || t('preview.remoteImage');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'mf-load-image';
  button.textContent = t('preview.loadImage');
  hold.append(text, button);
  return hold;
}

/** The image a placeholder stands for, as it would have been drawn. */
export function loadedImage(src: string, alt: string): HTMLImageElement {
  const img = document.createElement('img');
  img.setAttribute('src', src);
  img.setAttribute('alt', alt);
  img.setAttribute('loading', 'lazy');
  img.setAttribute('decoding', 'async');
  return img;
}

/**
 * Work on the parsed HTML, not the live DOM: an <img> inside a template never loads, so the
 * rewritten address is the only one the webview ever requests. The nodes are returned as they are, ready to go
 * into the page: parsing a large document's HTML a second time would cost as much again (Markdown | Preview switch).
 */
export function prepareFragment(out: RenderOut, baseDir: string | null, opts: PrepareOpts = {}): DocumentFragment {
  const tpl = document.createElement('template');
  tpl.innerHTML = out.html;
  for (const img of tpl.content.querySelectorAll('img')) {
    const src = img.getAttribute('src');
    if (src !== null && opts.remoteImages === false && REMOTE.test(src.trim()) && !opts.loaded?.has(src.trim())) {
      img.replaceWith(placeholder(src.trim(), img.getAttribute('alt') ?? ''));
      continue;
    }
    if (src !== null) {
      const resolved = resolveImageSrc(src, baseDir);
      if (resolved) img.setAttribute('src', resolved);
      else {
        img.removeAttribute('src');
        img.setAttribute('data-unresolved', '');
      }
    }
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
  }
  if (out.frontMatter) tpl.content.prepend(frontMatterCard(out.frontMatter));
  return tpl.content;
}

/** `prepareFragment` as HTML. */
export function prepareHtml(out: RenderOut, baseDir: string | null, opts: PrepareOpts = {}): string {
  const tpl = document.createElement('template');
  tpl.content.append(prepareFragment(out, baseDir, opts));
  return tpl.innerHTML;
}

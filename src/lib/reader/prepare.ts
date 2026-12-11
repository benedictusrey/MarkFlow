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

/**
 * Work on the parsed HTML, not the live DOM: an <img> inside a template never loads, so the
 * rewritten address is the only one the webview ever requests.
 */
export function prepareHtml(out: RenderOut, baseDir: string | null): string {
  const tpl = document.createElement('template');
  tpl.innerHTML = out.html;
  for (const img of tpl.content.querySelectorAll('img')) {
    const src = img.getAttribute('src');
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
  return tpl.innerHTML;
}

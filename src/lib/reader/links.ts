// What a click on a link in the preview does.
import { resolveLocalPath } from '../editor/imageSrc';

export interface LinkDeps {
  scrollToId(id: string): void;
  openDocument(path: string): void;
  openExternal(url: string): void;
}

const MARKDOWN_FILE = /\.(?:md|markdown)$/i;

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * Route a click that landed on `target`. Every click on a link is cancelled so the webview never
 * navigates away from the app; only the cases below do anything. Returns whether a link was hit.
 */
export function routeLink(ev: Event, target: Element, root: Element, baseDir: string | null, deps: LinkDeps): boolean {
  const a = target.closest('a[href]');
  if (!a || !root.contains(a)) return false;
  ev.preventDefault();
  const href = (a.getAttribute('href') ?? '').trim();
  if (href.startsWith('#')) {
    const id = decode(href.slice(1));
    if (id) deps.scrollToId(id);
  } else if (/^(?:https?:|mailto:)/i.test(href)) {
    deps.openExternal(href);
  } else if (MARKDOWN_FILE.test(href.split(/[?#]/)[0]!)) {
    const path = resolveLocalPath(href, baseDir);
    if (path) deps.openDocument(path);
  }
  return true;
}

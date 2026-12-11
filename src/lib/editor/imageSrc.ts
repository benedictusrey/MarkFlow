// Turns the URL written in `![alt](url)` into something the webview can load.
import { convertFileSrc } from '@tauri-apps/api/core';

/** The folder holding `path`, or null when there is none (an untitled document). */
export function dirOf(path: string | null): string | null {
  if (!path) return null;
  const i = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return i > 0 ? path.slice(0, i) : null;
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** `a\b\..\c` becomes `a\c`; the drive or root prefix is kept. */
function join(base: string, rel: string): string {
  const parts = `${base}\\${rel}`.split(/[\\/]+/);
  const out: string[] = [];
  for (const p of parts) {
    if (p === '.' || p === '') continue;
    if (p === '..') {
      if (out.length > 1) out.pop();
    } else out.push(p);
  }
  return (/^[\\/]{2}/.test(base) ? '\\\\' : '') + out.join('\\');
}

const REMOTE = /^(?:https?|data|blob):/i;
const ABSOLUTE = /^(?:[A-Za-z]:[\\/]|\\\\)/;

function viaAssetProtocol(path: string): string {
  try {
    return convertFileSrc(path);
  } catch {
    return path;
  }
}

/**
 * Remote and data URLs load as they are. Local paths (relative to the document's folder, or absolute)
 * go through Tauri's asset protocol. An empty string means "cannot be resolved".
 */
export function resolveImageSrc(src: string, baseDir: string | null, toAsset: (path: string) => string = viaAssetProtocol): string {
  const s = src.trim();
  if (!s) return '';
  if (REMOTE.test(s)) return s;
  const bare = s.replace(/^file:\/\/\//i, '').replace(/^file:\/\//i, '');
  const path = decode(bare.split(/[?#]/)[0]!);
  if (ABSOLUTE.test(path) || /^\/[A-Za-z]:[\\/]/.test(path)) {
    return toAsset(join(path.replace(/^\//, ''), ''));
  }
  if (!baseDir) return '';
  return toAsset(join(baseDir, path));
}

/**
 * A link target that points at a file on disk, as an absolute path: relative paths resolve against the
 * document's folder, `#fragment` and `?query` are dropped. Null for URLs with a scheme and for relative paths
 * in a document with no folder.
 */
export function resolveLocalPath(href: string, baseDir: string | null): string | null {
  const s = href.trim();
  if (!s || /^[A-Za-z][A-Za-z0-9+.-]+:/.test(s)) return null;
  const path = decode(s.split(/[?#]/)[0]!);
  if (!path) return null;
  if (ABSOLUTE.test(path)) return join(path, '');
  return baseDir ? join(baseDir, path) : null;
}

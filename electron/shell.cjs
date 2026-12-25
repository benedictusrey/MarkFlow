// The parts of the shell that need no Electron, so they can be tested alone.
const path = require('node:path');
const { fileURLToPath } = require('node:url');

const PAGE = 'tauri://localhost';

/** The file in `root` a page address stands for, or null when it points outside. */
function pageFile(root, url) {
  let name;
  try {
    name = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  if (name.includes('\0')) return null;
  const file = path.join(root, name === '/' ? 'index.html' : name);
  return file.startsWith(root + path.sep) ? file : null;
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const typeOf = (file) => TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

/** The window's place from last time, unless it would now be off every screen. */
function savedBounds(saved, areas, min) {
  const n = (v) => Number.isFinite(v);
  if (!saved || !n(saved.width) || !n(saved.height)) return {};
  const size = { width: Math.max(min.width, Math.round(saved.width)), height: Math.max(min.height, Math.round(saved.height)) };
  const seen = n(saved.x) && n(saved.y) && areas.some((a) => saved.x + 80 < a.x + a.width && saved.x + size.width > a.x + 80 && saved.y >= a.y - 8 && saved.y + 40 < a.y + a.height);
  return seen ? { ...size, x: Math.round(saved.x), y: Math.round(saved.y) } : size;
}

/** A save dialog on Linux leaves the extension to the user: add the one they were offered, never onto an existing file. */
function withExtension(file, filters, exists) {
  const ext = filters?.[0]?.extensions?.[0];
  if (!file || !ext || ext === '*' || path.extname(file)) return file;
  const full = `${file}.${ext}`;
  return exists(full) ? file : full;
}

/** Desktops start an app with `file://` addresses; the core takes paths. */
function launchArgs(args) {
  return args.map((a) => {
    try {
      return a.startsWith('file://') ? fileURLToPath(a) : a;
    } catch {
      return a;
    }
  });
}

module.exports = { PAGE, launchArgs, pageFile, savedBounds, typeOf, withExtension };

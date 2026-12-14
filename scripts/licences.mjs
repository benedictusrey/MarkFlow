// Third-party licences for About → Third-party licences, generated before every build (`beforeBuildCommand`).
//
// - Rust: `cargo about generate --format json` over src-tauri (Windows, macOS and Linux targets, no build or dev
//   dependencies; the accepted licences are in src-tauri/about.toml). cargo-about lives in
//   .tools/cargo/bin (README) or on PATH.
// - npm: every package package-lock.json marks as shipped (not dev), with the licence text from its own folder.
//
// Identical licence texts are kept once, with the packages that use them. The result is
// src/generated/licences.json (git-ignored), which the About page imports on demand. It is rebuilt only when
// Cargo.lock, package-lock.json or about.toml changed.
//
// A release build needs cargo-about: without it the build fails, so no installer ships without the list. A debug
// build (TAURI_ENV_DEBUG=true, as e2e runs) or `--allow-missing` writes the npm part and says the Rust part is missing.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'src', 'generated', 'licences.json');
const allowMissing = process.argv.includes('--allow-missing') || process.env.TAURI_ENV_DEBUG === 'true';

const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const stamp = createHash('sha256').update(read('src-tauri/Cargo.lock')).update(read('package-lock.json')).update(read('src-tauri/about.toml')).digest('hex');

if (fs.existsSync(out)) {
  try {
    const prev = JSON.parse(fs.readFileSync(out, 'utf8'));
    if (prev.stamp === stamp && (prev.rust || allowMissing)) {
      console.log('licences: up to date');
      process.exit(0);
    }
  } catch {
    // Regenerate.
  }
}

/** Collapse whitespace so the same licence with different wrapping counts once. */
const norm = (s) => s.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

/** id → { id, name, text, packages:Set } keyed by the normalised text. */
const groups = new Map();
function add(id, name, text, pkg) {
  const body = norm(text);
  const key = `${id}\n${body}`;
  let g = groups.get(key);
  if (!g) groups.set(key, (g = { id, name, text: body, packages: new Set() }));
  g.packages.add(pkg);
}

// ---- Rust
function cargoAbout() {
  const exe = process.platform === 'win32' ? 'cargo-about.exe' : 'cargo-about';
  const local = path.join(root, '.tools', 'cargo', 'bin', exe);
  return fs.existsSync(local) ? local : 'cargo-about';
}
const about = spawnSync(cargoAbout(), ['generate', '--format', 'json', '-m', path.join('src-tauri', 'Cargo.toml'), '-c', path.join('src-tauri', 'about.toml')], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 256 * 1024 * 1024,
});
let rust = false;
if (about.status === 0) {
  const data = JSON.parse(about.stdout);
  for (const lic of data.licenses) {
    for (const used of lic.used_by) add(lic.id, lic.name, lic.text, `${used.crate.name} ${used.crate.version}`);
  }
  rust = true;
} else if (allowMissing) {
  console.warn('licences: cargo-about is not available; the Rust crates are left out of this (debug) build');
} else {
  console.error(about.error ? `licences: cargo-about could not run (${about.error.message}). Install it: see README, "Build prerequisites".` : about.stderr);
  process.exit(1);
}

// ---- npm
const lock = JSON.parse(read('package-lock.json'));
const LICENCE_FILE = /^(licen[cs]e|copying|notice)(\.(md|txt|markdown))?$/i;
let missingText = 0;
for (const [where, meta] of Object.entries(lock.packages)) {
  if (!where || meta.dev || meta.devOptional) continue;
  const dir = path.join(root, where);
  const name = where.replace(/^.*node_modules\//, '');
  let pkg = {};
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    continue; // An optional package that is not installed on this platform.
  }
  const id = meta.license ?? (typeof pkg.license === 'string' ? pkg.license : 'See package');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => LICENCE_FILE.test(f)).sort() : [];
  const text = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n\n');
  if (!text) missingText++;
  add(id, id, text || `${name} is licensed under ${id}. The package does not include the licence text.`, `${name} ${meta.version ?? pkg.version ?? ''}`.trim());
}

const licences = [...groups.values()]
  .map((g) => ({ id: g.id, name: g.name, text: g.text, packages: [...g.packages].sort((a, b) => a.localeCompare(b)) }))
  .sort((a, b) => a.id.localeCompare(b.id) || b.packages.length - a.packages.length);

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ stamp, rust, licences }));
const count = licences.reduce((n, l) => n + l.packages.length, 0);
console.log(`licences: ${count} packages under ${licences.length} licence texts${rust ? '' : ' (npm only)'}; ${missingText} npm package(s) ship no licence file`);

// Gathers the installers of the current version in releases/v<version>/ and writes SHA256SUMS.txt for them.
//   node scripts/release.mjs [folder ...]   looks in the usual build folders and in any named here
// It publishes nothing, and it stops when an installer is missing.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const out = path.join(root, 'releases', `v${version}`);
const FILES = [
  `MarkFlow_${version}_x64-setup.exe`,
  `MarkFlow_${version}_universal.dmg`,
  `MarkFlow_${version}_amd64.AppImage`,
  `MarkFlow_${version}_amd64.deb`,
  `MarkFlow-${version}-1.x86_64.rpm`,
];
const from = [...process.argv.slice(2), path.join(root, 'src-tauri/target/release/bundle/nsis'), path.join(root, 'electron/out'), out];

fs.mkdirSync(out, { recursive: true });
const missing = [];
const sums = [];
for (const name of FILES) {
  const file = from.map((dir) => path.join(dir, name)).find((f) => fs.existsSync(f));
  if (!file) {
    missing.push(name);
    continue;
  }
  const to = path.join(out, name);
  if (path.resolve(file) !== to) fs.copyFileSync(file, to);
  sums.push(`${createHash('sha256').update(fs.readFileSync(to)).digest('hex')}  ${name}`);
  console.log(`${(fs.statSync(to).size / 1e6).toFixed(1).padStart(6)} MB  ${name}`);
}
fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`);
if (missing.length) {
  console.error(`Missing: ${missing.join(', ')}`);
  process.exit(1);
}

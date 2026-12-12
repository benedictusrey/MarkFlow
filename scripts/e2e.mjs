// `npm run e2e [-- --spec <file>] [-- --no-build]`: builds the debug app with its front end, then runs wdio.
// See e2e-plan.mjs for what the arguments do.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { plan } from './e2e-plan.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tauri = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
const wdio = path.join(root, 'node_modules', '@wdio', 'cli', 'bin', 'wdio.js');

function run(script, args) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const { build, runs } = plan(process.argv.slice(2));
if (build) run(tauri, ['build', '--debug', '--no-bundle']);
for (const args of runs) run(wdio, args);

// `npm run ram`: the four A2 budgets (architecture A2), measured on the release exe that `npm run ram` builds with
// `--features isolated-data`, so every run keeps its settings, recent list and recovery in a fresh folder under
// %TEMP% and never touches the user's own (or the Jump List).
//
//   idle       one 50 KB document in the Markdown view, 10 s after start             ≤ 120 MB
//   preview    a 1 MB document with 12 Mermaid diagrams and 24 KaTeX formulas,
//              switched to Preview (Ctrl+E), 15 s later                               ≤ 180 MB
//   minimised  the 50 KB document, minimised for 30 s                                ≤ 60 MB
//   installer  the NSIS installer, if one has been built (`npx tauri build`)        ≤ 8 MB
//
// Each scenario runs `--runs` times (default 3); the median is held against the budget. Exit code 1 if one is over.
// The measurement itself is scripts/measure-ram.ps1 (private working set of markflow.exe and its WebView2 tree).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeFixture } from './bench-typing.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const runs = Number(arg('--runs', '3'));
const exe = path.resolve(root, arg('--exe', 'src-tauri/target/release/markflow.exe'));
const only = arg('--only', '');
const MB = 1024 * 1024;

/** The 1 MB fixture: the typing fixture with 12 diagrams and 24 formulas spread through it, the first ones on top. */
export function previewFixture() {
  let md = makeFixture(1_030_000);
  const extra = [];
  for (let i = 0; i < 12; i++) {
    extra.push(`\n## Diagram ${i}\n\n\`\`\`mermaid\ngraph TD\n  A${i}[Start] --> B${i}{Check}\n  B${i} -->|yes| C${i}[Done]\n  B${i} -->|no| D${i}[Retry]\n\`\`\`\n`);
    extra.push(`\nInline math $e^{i\\pi} + ${i} = ${i - 1}$ and display:\n\n$$\n\\int_0^{${i + 1}} x^2\\,dx = \\frac{${(i + 1) ** 3}}{3}\n$$\n`);
  }
  const parts = md.split('\n## ');
  const step = Math.floor(parts.length / extra.length);
  for (let k = extra.length - 1; k >= 0; k--) parts.splice(1 + k * step, 0, extra[k].replace(/^\n## /, ''));
  return parts.join('\n## ');
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markflow-ram-fixtures-'));
const small = path.join(dir, 'ram-50k.md');
const large = path.join(dir, 'ram-1mb.md');
fs.writeFileSync(small, makeFixture(50_000));
fs.writeFileSync(large, previewFixture());

const scenarios = [
  { name: 'idle', budget: 120, args: ['-Open', small] },
  { name: 'preview', budget: 180, args: ['-Open', large, '-Preview', '-Seconds', '15'] },
  { name: 'minimised', budget: 60, args: ['-Open', small, '-Minimize'] },
].filter((s) => !only || only.split(',').includes(s.name));

/** WebView2 reuses a browser process that is still closing: wait for the last run's to go. */
function waitForWebViewExit() {
  const script = "for ($i = 0; $i -lt 30; $i++) { if (-not (Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | Where-Object { $_.CommandLine -match 'app\\.markflow\\.desktop' })) { exit 0 }; Start-Sleep -Seconds 1 }; exit 1";
  spawnSync('powershell', ['-NoProfile', '-Command', script], { stdio: 'ignore' });
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
let failed = false;
const report = [];
for (const s of scenarios) {
  const values = [];
  for (let r = 0; r < runs; r++) {
    waitForWebViewExit();
    const res = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'measure-ram.ps1'), '-Exe', exe, ...s.args], { cwd: root, encoding: 'utf8' });
    const out = `${res.stdout}${res.stderr}`;
    const total = /Total private working set: ([\d.]+) MB/.exec(out);
    if (res.status !== 0 && !total) {
      console.error(out);
      console.error(`ram: the ${s.name} run could not be measured`);
      process.exit(1);
    }
    if (/ERROR:/.test(out)) {
      console.error(out);
      process.exit(1);
    }
    values.push(Number(total[1]));
    console.log(`${s.name} run ${r + 1}: ${total[1]} MB`);
  }
  const m = median(values);
  const ok = m <= s.budget;
  failed ||= !ok;
  report.push(`${s.name.padEnd(10)} median ${String(m).padStart(6)} MB  budget ${s.budget} MB  ${ok ? 'OK' : 'OVER'}  (${values.join(', ')})`);
}

const bundle = path.join(root, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
const installer = fs.existsSync(bundle) ? fs.readdirSync(bundle).filter((f) => f.endsWith('-setup.exe')).map((f) => path.join(bundle, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] : undefined;
if (installer && !only) {
  const size = fs.statSync(installer).size;
  const ok = size <= 8 * MB;
  failed ||= !ok;
  report.push(`installer  ${(size / MB).toFixed(2)} MB  budget 8 MB  ${ok ? 'OK' : 'OVER'}  (${path.basename(installer)})`);
} else if (!only) {
  report.push('installer  not built (npx tauri build makes it)');
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(`\nA2 budgets (${runs} run${runs === 1 ? '' : 's'} each):\n${report.join('\n')}`);
process.exit(failed ? 1 : 0);

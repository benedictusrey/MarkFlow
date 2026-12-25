import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const application = path.join(root, 'src-tauri', 'target', 'debug', 'markflow.exe');
const nativeDriver = path.join(root, '.tools', 'edgedriver', 'msedgedriver.exe');

// Installed with: cargo install tauri-driver --locked --root .tools/cargo (falls back to ~/.cargo/bin)
const localDriver = path.join(root, '.tools', 'cargo', 'bin', 'tauri-driver.exe');
const tauriDriverExe = fs.existsSync(localDriver)
  ? localDriver
  : path.join(os.homedir(), '.cargo', 'bin', 'tauri-driver.exe');

// Debug builds read scripted file-dialog answers from this file (see src-tauri/src/commands.rs); specs write it.
process.env.MARKFLOW_TEST_DIALOG ??= path.join(os.tmpdir(), 'markflow-e2e-dialog.json');

// Debug builds keep recovery snapshots and history under this folder instead of the real app data.
process.env.MARKFLOW_DATA_DIR ??= path.join(os.tmpdir(), 'markflow-e2e-data');

let tauriDriver: ChildProcess | undefined;

function stopDriver() {
  tauriDriver?.kill();
  tauriDriver = undefined;
}

export const config: WebdriverIO.Config = {
  runner: 'local',
  hostname: '127.0.0.1',
  port: 4444,
  specs: ['./specs/**/*.e2e.ts'],
  maxInstances: 1,
  capabilities: [
    {
      maxInstances: 1,
      'tauri:options': { application },
    } as WebdriverIO.Capabilities,
  ],
  reporters: ['spec'],
  framework: 'mocha',
  mochaOpts: { ui: 'bdd', timeout: 60000 },
  logLevel: 'warn',

  // A run starts from a clean slate: recovery snapshots of an earlier run would be restored by the first launch.
  onPrepare: () => {
    fs.rmSync(path.join(process.env.MARKFLOW_DATA_DIR!, 'MarkFlow', 'recovery'), { recursive: true, force: true });
  },

  // Start tauri-driver (which proxies to msedgedriver) before the session.
  beforeSession: () => {
    // Each spec starts with one empty document, not with the files of the spec before it.
    fs.rmSync(path.join(process.env.MARKFLOW_DATA_DIR!, 'MarkFlow', 'session.json'), { force: true });
    tauriDriver = spawn(tauriDriverExe, ['--native-driver', nativeDriver], {
      stdio: [null, process.stdout, process.stderr],
    });
    return new Promise((resolve) => setTimeout(resolve, 1500));
  },
  afterSession: stopDriver,
  onComplete: stopDriver,
};

process.on('exit', stopDriver);
process.on('SIGINT', () => {
  stopDriver();
  process.exit(1);
});

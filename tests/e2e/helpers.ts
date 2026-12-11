import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { $, browser } from '@wdio/globals';

/** Where debug builds keep recovery snapshots and history during e2e runs (set in wdio.conf.ts). */
export const dataDir = () => path.join(process.env.MARKFLOW_DATA_DIR!, 'MarkFlow');

/** Forget any unsaved-session snapshot so one spec's leftovers never reappear in the next. */
export function wipeRecovery(): void {
  fs.rmSync(path.join(dataDir(), 'recovery'), { recursive: true, force: true });
}

/** The editor's editable element (CodeMirror's `.cm-content`), labelled "Document". */
export const docArea = () => $('.cm-content[aria-label="Document"]');

/** What the editor shows. Folded Markdown marks are not part of it, so match on words, not on syntax. */
export const docText = (): Promise<string> => browser.execute(() => document.querySelector('.cm-content')?.textContent ?? '');

/** Click into the document, jump to its end and type there. */
export async function typeInDoc(text: string): Promise<void> {
  const area = docArea();
  await area.click();
  await browser.keys(['Control', 'End']);
  await browser.releaseActions();
  await area.addValue(text);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const application = path.join(root, 'src-tauri', 'target', 'debug', 'markflow.exe');

/** Restart the app and open `file` through the real Open command (scripted dialog answer). */
export async function launchWith(file: string): Promise<void> {
  fs.writeFileSync(process.env.MARKFLOW_TEST_DIALOG!, JSON.stringify([[file]]));
  wipeRecovery();
  await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
  await docArea().waitForExist();
  await browser.keys(['Control', 'o']);
  await browser.releaseActions();
  await $('[aria-label="Open documents"] [role="tab"][aria-selected="true"]').waitForExist();
  await browser.waitUntil(async () => (await $('[aria-label="Open documents"] [role="tab"][aria-selected="true"]').getText()) === path.basename(file));
}

/** Press a chord, then release every modifier. */
export async function chord(...keys: string[]): Promise<void> {
  await browser.keys(keys);
  await browser.releaseActions();
}

/** Wait until at least one element matches (the strict `$` refuses selectors that match many). */
export async function waitForAny(selector: string, timeout = 10000): Promise<void> {
  await browser.waitUntil(() => browser.execute((s) => document.querySelector(s) !== null, selector), { timeout, timeoutMsg: `nothing matched ${selector}` });
}

/**
 * Can this session use the Windows clipboard at all? A locked or disconnected desktop (or another program holding
 * the clipboard open) refuses every read and write, whatever the app does; the specs that need the real clipboard
 * skip themselves then instead of failing for a reason that is not in the app.
 */
export function osClipboardWorks(): boolean {
  const r = spawnSync('powershell', ['-NoProfile', '-Command', 'Set-Clipboard -Value probe; if ((Get-Clipboard) -ne "probe") { exit 1 }'], { timeout: 15000 });
  return r.status === 0;
}

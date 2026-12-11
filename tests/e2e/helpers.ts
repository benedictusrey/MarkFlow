import fs from 'node:fs';
import path from 'node:path';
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

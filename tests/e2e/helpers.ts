import fs from 'node:fs';
import path from 'node:path';

/** Where debug builds keep recovery snapshots and history during e2e runs (set in wdio.conf.ts). */
export const dataDir = () => path.join(process.env.MARKFLOW_DATA_DIR!, 'MarkFlow');

/** Forget any unsaved-session snapshot so one spec's leftovers never reappear in the next. */
export function wipeRecovery(): void {
  fs.rmSync(path.join(dataDir(), 'recovery'), { recursive: true, force: true });
}

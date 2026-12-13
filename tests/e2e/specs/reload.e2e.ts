import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, $, expect } from '@wdio/globals';
import { dataDir, docArea, docText, typeInDoc, wipeRecovery } from '../helpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const application = path.join(root, 'src-tauri', 'target', 'debug', 'markflow.exe');

describe('reload keys and unread recovery (final review F1, F3)', () => {
  it('F5 does not reload the app: the page and its unsaved text stay', async () => {
    wipeRecovery();
    await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
    await docArea().waitForExist();
    await typeInDoc('# Draft\n\nTyped a moment ago.');
    // A mark on this page: a reload would start a new page without it.
    await browser.execute(() => ((window as unknown as { __mfPage?: number }).__mfPage = 42));
    // WebDriver key events never reach WebView2's accelerator handling, so F5 goes in as real keyboard input, and only
    // once the app's own window (found by its title) is in front: nothing is ever typed into another program.
    const title = await browser.getTitle();
    const script = `$w = New-Object -ComObject WScript.Shell; if ($w.AppActivate('${title.replace(/'/g, "''")}')) { Start-Sleep -Milliseconds 300; $w.SendKeys('{F5}'); 'sent' } else { 'not-found' }`;
    const sent = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();
    expect(sent).toBe('sent');
    await browser.pause(2000);
    expect(await browser.execute(() => (window as unknown as { __mfPage?: number }).__mfPage)).toBe(42);
    expect(await docText()).toContain('Typed a moment ago.');
  });

  it('an unreadable session file is reported and kept, never deleted', async () => {
    wipeRecovery();
    const dir = path.join(dataDir(), 'recovery');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'session.json'), '{"not": "a session"');
    await browser.reloadSession({ 'tauri:options': { application } } as WebdriverIO.Capabilities);
    await docArea().waitForExist();
    await expect($('[role="alert"]')).toHaveText(expect.stringContaining('Nothing was deleted'));
    // Past the 5 s idle write: the new page's empty set must not have removed the old bytes.
    await browser.pause(6000);
    const kept = fs.readdirSync(dir).filter((f) => f.startsWith('session.unread-'));
    expect(kept).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, kept[0]!), 'utf8')).toBe('{"not": "a session"');
  });

  after(() => wipeRecovery());
});

import fs from 'node:fs';
import path from 'node:path';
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

/** What the mocked clipboard holds, by MIME type ('text/plain', 'text/html'). */
export type MockClip = Record<string, string>;

/**
 * Put a pretend clipboard in the page, so clipboard specs never read or overwrite the user's real one (R85).
 *
 * - The clipboard plugin's commands (`plugin:clipboard-manager|…`, behind Copy diagnostics, the ribbon's Paste, Cut,
 *   Copy and Copy as HTML) answer from and write to the mock instead of reaching Rust (their IPC requests are
 *   answered in the page).
 * - `navigator.clipboard` reads and writes the mock.
 * - Ctrl+C, Ctrl+X, Ctrl+V and Ctrl+Shift+V still go through the app's own key handling; then the browser's native
 *   copy, cut or paste (the one that would touch the system clipboard) is cancelled, and the same event is raised
 *   with the mock's data instead, so the editor's paste, cut and copy handlers run as they would for real.
 *
 * Call it after every launch (a new session is a new page).
 */
export async function mockClipboard(initial: MockClip = {}): Promise<void> {
  await browser.execute((init: MockClip) => {
    const w = window as unknown as { __mfClip?: MockClip };
    w.__mfClip = { ...init };
    const clip = () => w.__mfClip!;
    // `__TAURI_INTERNALS__.invoke` cannot be redefined, but every command reaches Rust as a fetch to the IPC
    // origin (`http://ipc.localhost/<command>`): the clipboard plugin's ones are answered here instead.
    const plugin = (cmd: string, args: Record<string, unknown>): unknown => {
      switch (cmd) {
        case 'read_text':
          if (!clip()['text/plain']) throw new Error('The clipboard holds no text');
          return clip()['text/plain'];
        case 'write_text':
          w.__mfClip = { 'text/plain': String(args.text ?? '') };
          return null;
        case 'write_html':
          w.__mfClip = { 'text/html': String(args.html ?? ''), 'text/plain': String(args.altText ?? args.alt_text ?? '') };
          return null;
        case 'clear':
          w.__mfClip = {};
          return null;
        default:
          throw new Error(`the e2e clipboard mock has no ${cmd}`);
      }
    };
    const realFetch = window.fetch.bind(window);
    const PREFIX = 'plugin:clipboard-manager|';
    window.fetch = async (input: RequestInfo | URL, opts?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      const cmd = decodeURIComponent(url.pathname.slice(1));
      if (url.hostname !== 'ipc.localhost' || !cmd.startsWith(PREFIX)) return realFetch(input, opts);
      const args = typeof opts?.body === 'string' && opts.body ? (JSON.parse(opts.body) as Record<string, unknown>) : {};
      try {
        const value = plugin(cmd.slice(PREFIX.length), args);
        return new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json', 'Tauri-Response': 'ok' } });
      } catch (e) {
        return new Response(JSON.stringify(String(e instanceof Error ? e.message : e)), { headers: { 'Content-Type': 'application/json', 'Tauri-Response': 'error' } });
      }
    };

    const blobs = (c: MockClip) =>
      new ClipboardItem(Object.fromEntries(Object.entries(c).map(([type, text]) => [type, new Blob([text], { type })])));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: async () => clip()['text/plain'] ?? '',
        writeText: async (text: string) => void (w.__mfClip = { 'text/plain': text }),
        read: async () => [blobs(clip())],
        write: async (items: ClipboardItem[]) => {
          const next: MockClip = {};
          for (const item of items) for (const type of item.types) next[type] = await (await item.getType(type)).text();
          w.__mfClip = next;
        },
      },
    });

    // The shortcuts: let the app see the key press, then swap the native clipboard action for a mocked one.
    window.addEventListener(
      'keydown',
      (e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const key = e.key.toLowerCase();
        const type = key === 'v' ? 'paste' : (key === 'c' || key === 'x') && !e.shiftKey ? (key === 'c' ? 'copy' : 'cut') : '';
        const target = e.target as HTMLElement | null;
        if (!type || !target) return;
        // Added now, it runs after the target's own listeners (CodeMirror's among them) and whatever they stop.
        const swap = (ev: Event) => {
          ev.preventDefault();
          setTimeout(() => {
            const dt = new DataTransfer();
            if (type === 'paste') for (const [t, v] of Object.entries(clip())) dt.setData(t, v);
            const ce = new ClipboardEvent(type, { clipboardData: dt, bubbles: true, cancelable: true });
            target.dispatchEvent(ce);
            if (type !== 'paste' && ce.defaultPrevented) {
              const next: MockClip = {};
              for (const t of dt.types) next[t] = dt.getData(t);
              w.__mfClip = next;
            }
          });
        };
        target.addEventListener('keydown', swap, { once: true });
        setTimeout(() => target.removeEventListener('keydown', swap));
      },
      true,
    );
    // Anything else that would still reach the system clipboard (a trusted copy, cut or paste) is stopped.
    for (const type of ['copy', 'cut', 'paste'])
      window.addEventListener(
        type,
        (e) => {
          if (e.isTrusted) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
        },
        true,
      );
  }, initial);
}

/** What the mocked clipboard holds now. */
export const mockClipboardData = (): Promise<MockClip> => browser.execute(() => ({ ...((window as unknown as { __mfClip?: MockClip }).__mfClip ?? {}) }));

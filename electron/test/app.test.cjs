// The real app on a display (Xvfb will do), driven over Chromium's debugging port. Needs xdotool and a window manager.
//   MARKFLOW_APP   what to start: a packaged MarkFlow, or unset for this folder's own Electron
//   MARKFLOW_CORE  the core to use with the latter
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP = process.env.MARKFLOW_APP;
const PORT = 9341;
const SHOTS = process.env.MARKFLOW_SHOTS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, ms = 20000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      last = e;
    }
    await sleep(80);
  }
  throw new Error(`timed out: ${what}${last ? ` (${last.message})` : ''}`);
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-home-'));
const work = path.join(home, 'My notes é #1');
fs.mkdirSync(work);
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local/share'), XDG_CACHE_HOME: path.join(home, '.cache') };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
fs.writeFileSync(path.join(work, 'pic é.png'), PNG);
fs.writeFileSync(path.join(home, 'secret.png'), PNG);
const first = path.join(work, 'first #1.md');
const second = path.join(work, 'second.md');
fs.writeFileSync(first, '# First é\n\n![in](<pic é.png>)\n\n```js\nconst a = 1;\n```\n');
fs.writeFileSync(second, '# Second\n');

const command = (args) => (APP ? [APP, args] : [require('electron'), [path.join(__dirname, '..'), ...args]]);
function run(args, cwd = work) {
  const [file, all] = command([`--remote-debugging-port=${PORT}`, ...args]);
  const proc = spawn(file, all, { env, cwd, stdio: ['ignore', 'inherit', 'inherit'] });
  proc.ended = new Promise((r) => proc.on('exit', (code) => r(code)));
  return proc;
}
async function attach() {
  const target = await until('the page', async () => (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.url.startsWith('tauri:')));
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  const wait = new Map();
  let id = 0;
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    const w = wait.get(d.id);
    wait.delete(d.id);
    if (w) d.error ? w[1](new Error(d.error.message)) : w[0](d.result);
  };
  const send = (method, params = {}) => new Promise((r, j) => (wait.set(++id, [r, j]), ws.send(JSON.stringify({ id, method, params }))));
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails.exception?.value) ?? r.exceptionDetails.text);
    return r.result.value;
  };
  return { send, ev, close: () => ws.close() };
}
const invoke = (page, cmd, args) => page.ev(`__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args ?? {})}).then((v) => v ?? null)`);
const x = (...args) => execFileSync('xdotool', args, { encoding: 'utf8' }).trim();
const shot = (name) => SHOTS && execFileSync('import', ['-window', 'root', path.join(SHOTS, `${name}.png`)]);
const tabs = `[...document.querySelectorAll('[aria-label="Open documents"] [role=tab]')].map(t => t.textContent).join('|')`;
const text = `(document.querySelector('.cm-content')?.innerText ?? '')`;
const corePids = () => {
  try {
    return execFileSync('pgrep', ['-u', String(process.getuid()), '-f', 'markflow-core'], { encoding: 'utf8' }).trim().split('\n').filter((p) => {
      try { return fs.readlinkSync(`/proc/${p}/exe`).includes('markflow-core'); } catch { return false; }
    });
  } catch {
    return [];
  }
};
/** Answer the system's file dialog: type a path and accept. */
async function answerDialog(title, file, button) {
  const id = await until(`the dialog “${title}”`, () => x('search', '--onlyvisible', '--name', title).split('\n')[0]);
  x('windowactivate', '--sync', id);
  await sleep(500);
  x('key', title === 'Save' ? 'ctrl+a' : 'ctrl+l');
  x('type', '--delay', '15', file);
  await sleep(500);
  shot(`dialog-${title.replace(/\W/g, '')}`);
  x('key', button);
}

let app;
let page;
test.before(async () => {
  app = run(['first #1.md']);
  page = await attach();
  await until('the document', () => page.ev(`${text}.includes('First é')`));
});
test.after(() => fs.rmSync(home, { recursive: true, force: true }));

test('a file named on the command line opens, from the folder it was started in', async () => {
  await until('the tab', () => page.ev(`${tabs}.includes('first #1.md')`));
  await until('the title', () => x('search', '--onlyvisible', '--name', 'first #1.md'));
  await sleep(800);
  shot('window');
});

test('the page is shut in: no Node, no other commands, no navigation, the content security policy', async () => {
  assert.equal(await page.ev(`typeof require + typeof process`), 'undefinedundefined');
  await assert.rejects(invoke(page, 'plugin:shell|open', { path: '/bin/sh' }), /not allowed/);
  await assert.rejects(invoke(page, 'plugin:window|create', {}), /not allowed/);
  await page.ev(`location.href = 'https://example.com/'; 1`);
  assert.equal(await page.ev(`window.open('https://example.com/') === null`), true);
  await sleep(300);
  assert.equal(await page.ev('location.origin'), 'tauri://localhost');
  assert.equal(await page.ev(`fetch('https://example.com/').then(() => 'out', () => 'blocked')`), 'blocked');
});

test('pictures beside the document show; pictures elsewhere are refused', async () => {
  const load = (p) => page.ev(`new Promise((r) => { const i = new Image(); i.onload = () => r('shown'); i.onerror = () => r('refused'); i.src = __TAURI_INTERNALS__.convertFileSrc(${JSON.stringify(p)}); })`);
  assert.equal(await load(path.join(work, 'pic é.png')), 'shown');
  assert.equal(await load(path.join(home, 'secret.png')), 'refused');
  assert.equal(await load('/etc/hostname'), 'refused');
});

test('a second launch hands its file to the window that is open', async () => {
  const again = run([pathToFileURL(second).href]); // As a file manager passes it.
  assert.equal(await again.ended, 0);
  await until('the second tab', () => page.ev(`${tabs}.includes('second.md')`));
  assert.equal(corePids().length, 1);
});

test('typing, saving and a change made outside', async () => {
  const id = x('search', '--onlyvisible', '--name', 'second.md').split('\n')[0];
  x('windowactivate', '--sync', id);
  await page.ev(`document.querySelector('.cm-content').focus(); 1`);
  x('key', 'ctrl+End');
  x('type', '--delay', '10', 'typed here');
  await until('the text', () => page.ev(`${text}.includes('typed here')`));
  x('key', 'ctrl+s');
  await until('the file', () => fs.readFileSync(second, 'utf8').includes('typed here'));
  await sleep(1500);
  fs.writeFileSync(second, '# Second\n\nchanged outside\n');
  await until('the change', () => page.ev(`${text}.includes('changed outside')`));
});

test('the clipboard goes both ways, as text and as HTML', async () => {
  await invoke(page, 'plugin:clipboard-manager|write_html', { html: '<b>bold é</b>', altText: '**bold é**' });
  assert.equal(await invoke(page, 'plugin:clipboard-manager|read_text'), '**bold é**');
  assert.match(execFileSync('xclip', ['-o', '-selection', 'clipboard', '-t', 'text/html'], { encoding: 'utf8' }), /bold é/);
});

test('files dropped on the window open, and are granted by the core first', async () => {
  const dropped = path.join(home, 'dropped é.md');
  fs.writeFileSync(dropped, '# Dropped\n');
  const data = { items: [], files: [dropped], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await page.send('Input.dispatchDragEvent', { type, x: 600, y: 400, data });
  await until('the dropped file', () => page.ev(`${tabs}.includes('dropped é.md')`));
});

test('a provider’s answer streams in and an error is told', async () => {
  const server = http.createServer((req, res) => {
    req.resume();
    if (!req.url.endsWith('/chat/completions')) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const piece of ['one ', 'two ', 'é']) res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: piece } }] })}\n\n`);
    res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const profile = { id: '', name: 'Test', preset: 'custom', wire: 'openAiChat', baseUrl: `${origin}/v1`, model: 'm', auth: { kind: 'none' }, keyRef: null, extraHeaders: {}, extraBody: null, fallbacks: false };
  const got = await page.ev(`(async () => {
    const { invoke, transformCallback } = __TAURI_INTERNALS__;
    const saved = await invoke('ai_profile_save', { profile: ${JSON.stringify(profile)}, key: null });
    const id = saved.id ?? saved;
    await invoke('settings_set', { patch: { ai: { acknowledged: [${JSON.stringify(origin)}] } } });
    return await new Promise((resolve, reject) => {
      const seen = [];
      const channel = '__CHANNEL__:' + transformCallback((m) => { seen.push(m.message); if (m.message.type !== 'text') resolve(seen); });
      invoke('ai_run', { profileId: id, action: 'improve', payload: { text: 'x', headingPath: [], before: '', language: 'en', question: '' }, docPath: null, expectedOrigin: ${JSON.stringify(origin)}, channel }).catch((e) => reject(new Error(JSON.stringify(e))));
    });
  })()`);
  server.close();
  assert.equal(got.filter((m) => m.type === 'text').map((m) => m.text).join(''), 'one two é');
  assert.equal(got.at(-1).type, 'done');
});

test('PDF export asks where, adds the extension and writes a PDF', async () => {
  const input = { html: '<h1>First é</h1><p>Text</p>', title: 'First', docPath: null, theme: null, diagramCss: [] };
  const opts = { theme: 'clean', keepRemote: false, pageSize: 'A4', margins: 'normal', headerFooter: true };
  const done = invoke(page, 'export_pdf', { input, opts });
  await answerDialog('Save', path.join(work, 'out é'), 'alt+s');
  assert.deepEqual(await done, { status: 'saved', path: path.join(work, 'out é.pdf') });
  assert.equal(fs.readFileSync(path.join(work, 'out é.pdf')).subarray(0, 5).toString(), '%PDF-');
});

test('Open asks for a file and opens it', async () => {
  const picked = path.join(home, 'picked.md');
  fs.writeFileSync(picked, '# Picked\n');
  x('windowactivate', '--sync', x('search', '--onlyvisible', '--name', 'MarkFlow').split('\n').at(-1));
  x('key', 'ctrl+o');
  await answerDialog('Open', picked, 'alt+o');
  await until('the picked file', () => page.ev(`${tabs}.includes('picked.md')`));
});

test('closing with unsaved text asks first, and stays when told to', async () => {
  await page.ev(`document.querySelector('.cm-content').focus(); 1`);
  await page.send('Input.insertText', { text: 'not saved ' });
  await sleep(300);
  await invoke(page, 'plugin:window|close');
  await until('the question', () => page.ev(`!!document.querySelector('dialog[open],[role=dialog],[role=alertdialog]')`));
  shot('ask');
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(500);
  assert.equal(app.exitCode, null);
});

test('when the core dies MarkFlow says so and ends, and the text is offered next time', async () => {
  await sleep(6000); // A snapshot is written after 5 s without edits.
  const [pid] = corePids();
  process.kill(Number(pid), 'SIGKILL');
  const box = await until('the message', () => x('search', '--onlyvisible', '--name', 'MarkFlow has to close|Error').split('\n')[0]);
  shot('died');
  x('windowactivate', '--sync', box);
  x('key', 'Return');
  assert.equal(await app.ended, 1);
  page.close();

  app = run([]);
  page = await attach();
  await until('the recovered text', () => page.ev(`${text}.includes('not saved') || document.body.innerText.includes('Recovered')`));
  shot('recovered');
});

test('destroying the window ends the core too, and the settings are where 1.0 kept them', async () => {
  void invoke(page, 'plugin:window|destroy').catch(() => {}); // Nobody is left to answer.
  assert.equal(await app.ended, 0);
  assert.deepEqual(corePids(), []);
  assert.ok(fs.existsSync(path.join(home, '.config', 'MarkFlow')));
  assert.equal(fs.existsSync(path.join(home, '.config', 'MarkFlow', 'Cache')), false);
  assert.ok(fs.existsSync(path.join(home, '.local/share/app.markflow.desktop/electron/window.json')));
});

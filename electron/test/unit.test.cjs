const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lines, startCore, systemEnv } = require('../core.cjs');
const { launchArgs, pageFile, savedBounds, withExtension } = require('../shell.cjs');

test('lines are put together however the stream is cut, inside a character too', () => {
  const all = Buffer.from('{"a":"é"}\n{"b":2}\n\n{"c":');
  for (let cut = 1; cut < all.length; cut++) {
    const got = [];
    const feed = lines((l) => got.push(l));
    feed(all.subarray(0, cut));
    feed(all.subarray(cut));
    assert.deepEqual(got, ['{"a":"é"}', '{"b":2}']);
  }
});

/** A stand-in for the core: answers `echo`, fails `bad`, asks on `ask`, dies on `die`. */
const FAKE = `
const out = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
let asking;
require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l);
  if (m.t === 'reply') return out({ t: 'result', id: asking, ok: m.value });
  if (m.cmd === 'echo') return out({ t: 'result', id: m.id, ok: { args: m.args, bytes: m.bytes, headers: m.headers } });
  if (m.cmd === 'bad') return out({ t: 'result', id: m.id, err: { kind: 'notFound' } });
  if (m.cmd === 'ask') { asking = m.id; return out({ t: 'ask', id: 5, what: 'dialog', args: {} }); }
  if (m.cmd === 'die') process.exit(3);
}).on('close', () => process.exit(0));`;
const start = (on = {}) => startCore(process.execPath, ['-e', FAKE], process.env, { event() {}, channel() {}, ask: () => ['/x y.md'], exit() {}, ...on });

test('commands go to the core and their answers and errors come back', async () => {
  const core = start();
  assert.deepEqual((await core.invoke('echo', '{"path":"/a b/é#.md"}')).args, { path: '/a b/é#.md' });
  assert.equal((await core.invoke('echo', undefined, new Uint8Array([0, 1]), { 'x-doc-path': 'a' })).bytes, 'AAE=');
  await assert.rejects(core.invoke('bad', '{}'), { kind: 'notFound' });
  assert.deepEqual(await core.invoke('ask', '{}'), ['/x y.md']);
  await core.stop();
});

test('a core that dies fails what was waiting and says so; one that was stopped does not', async () => {
  let exits = 0;
  const died = start({ exit: () => exits++ });
  await assert.rejects(died.invoke('die', '{}'), (e) => e === 'MarkFlow is closing');
  assert.equal(exits, 1);
  const stopped = start({ exit: () => exits++ });
  await stopped.invoke('echo', '{}');
  await stopped.stop();
  assert.equal(exits, 1);
});

test('programs the core starts do not get the AppImage’s own libraries', () => {
  const env = systemEnv({ APPDIR: '/tmp/.mount_x', LD_LIBRARY_PATH: '/tmp/.mount_x/usr/lib:/opt/lib', GSETTINGS_SCHEMA_DIR: '/tmp/.mount_x/s', HOME: '/h' });
  assert.equal(env.LD_LIBRARY_PATH, '/opt/lib');
  assert.equal('GSETTINGS_SCHEMA_DIR' in env, false);
  assert.equal(env.HOME, '/h');
});

test('page addresses stay inside the page folder', () => {
  const root = path.resolve('/app/dist');
  assert.equal(pageFile(root, 'tauri://localhost/'), path.join(root, 'index.html'));
  assert.equal(pageFile(root, 'tauri://localhost/assets/a.js'), path.join(root, 'assets', 'a.js'));
  assert.equal(pageFile(root, 'tauri://localhost/%2e%2e%2f%2e%2e%2fetc/passwd'), null);
  assert.equal(pageFile(root, 'tauri://localhost/%00'), null);
});

test('the window comes back where it was, but never off every screen or too small', () => {
  const area = [{ x: 0, y: 0, width: 1920, height: 1080 }];
  const min = { width: 720, height: 480 };
  assert.deepEqual(savedBounds({ x: 10, y: 20, width: 900, height: 700 }, area, min), { x: 10, y: 20, width: 900, height: 700 });
  assert.deepEqual(savedBounds({ x: 5000, y: 20, width: 100, height: 700 }, area, min), { width: 720, height: 700 });
  assert.deepEqual(savedBounds(null, area, min), {});
});

test('a name typed without an extension gets the offered one, unless that file exists', () => {
  const md = [{ name: 'Markdown', extensions: ['md'] }];
  assert.equal(withExtension('/a/notes', md, () => false), '/a/notes.md');
  assert.equal(withExtension('/a/notes', md, () => true), '/a/notes');
  assert.equal(withExtension('/a/notes.txt', md, () => false), '/a/notes.txt');
});

test('files a desktop passes as addresses become paths', () => {
  const file = path.resolve('/a b/é#.md');
  assert.deepEqual(launchArgs([require('node:url').pathToFileURL(file).href, 'x.md', '--new', 'file://%zz']), [file, 'x.md', '--new', 'file://%zz']);
});

test('the version is the app’s version', () => {
  const read = (p) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', p), 'utf8'));
  assert.equal(read('package.json').version, read('../src-tauri/tauri.conf.json').version);
});

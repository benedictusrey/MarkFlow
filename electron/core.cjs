// The Rust core (src-tauri, `markflow-core`) as a child process: one JSON object per line each way.
// See src-tauri/src/headless.rs for the other end.
const { spawn } = require('node:child_process');

/** Calls `onLine` with every complete line of a byte stream, however it is cut. */
function lines(onLine) {
  let held = [];
  return (chunk) => {
    let from = 0;
    for (let nl; (nl = chunk.indexOf(10, from)) >= 0; from = nl + 1) {
      held.push(chunk.subarray(from, nl));
      const line = Buffer.concat(held).toString('utf8');
      held = [];
      if (line) onLine(line);
    }
    if (from < chunk.length) held.push(chunk.subarray(from));
  };
}

/**
 * An AppImage puts its own folders into these for the app's sake. The programs the core starts (the browser, the file
 * manager) must get the system's, or they load the wrong libraries.
 */
function systemEnv(env) {
  const out = { ...env };
  if (!env.APPDIR) return out;
  for (const name of ['LD_LIBRARY_PATH', 'PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR']) {
    if (out[name] === undefined) continue;
    const kept = out[name].split(':').filter((p) => p && !p.startsWith(env.APPDIR));
    if (kept.length) out[name] = kept.join(':');
    else delete out[name];
  }
  return out;
}

/**
 * Start the core. `on.event(name, payload)`, `on.channel(id, index, message)`, `on.ask(what, args)` (resolves to the
 * answer) and `on.exit()` (it ended without being told to).
 */
function startCore(file, args, env, on) {
  const child = spawn(file, args, { stdio: ['pipe', 'pipe', 'inherit'], env });
  const waiting = new Map();
  let next = 1;
  let closing = false;
  let gone = false;

  const write = (line) => {
    if (!gone && !closing) child.stdin.write(`${line}\n`);
  };
  const request = (message) =>
    new Promise((resolve, reject) => {
      if (gone || closing) return reject('MarkFlow is closing');
      const id = next++;
      waiting.set(id, { resolve, reject });
      // `message` is the text of a JSON object without its braces: a document is not parsed just to be passed on.
      write(`{"id":${id},${message}}`);
    });

  const receive = {
    result(m) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (!w) return;
      if ('err' in m) w.reject(m.err);
      else w.resolve('bytes' in m ? Buffer.from(m.bytes, 'base64') : m.ok);
    },
    event: (m) => on.event(m.name, m.payload),
    channel: (m) => on.channel(m.id, m.index, m.message),
    ask: (m) =>
      Promise.resolve()
        .then(() => on.ask(m.what, m.args))
        .catch(() => null)
        .then((value) => write(JSON.stringify({ t: 'reply', id: m.id, value: value ?? null }))),
  };
  child.stdout.on('data', lines((line) => {
    const m = JSON.parse(line);
    receive[m.t]?.(m);
  }));

  const ended = new Promise((resolve) => {
    const end = () => {
      if (gone) return;
      gone = true;
      for (const w of waiting.values()) w.reject('MarkFlow is closing');
      waiting.clear();
      resolve();
      if (!closing) on.exit();
    };
    child.on('error', end);
    child.on('exit', end);
  });
  child.stdin.on('error', () => {}); // The core is gone: `exit` says so.

  return {
    /** Run a command. `json` is the text of its arguments, `bytes` a raw body instead. */
    invoke: (cmd, json, bytes, headers) =>
      request(
        `"t":"invoke","cmd":${JSON.stringify(cmd)},"headers":${JSON.stringify(headers ?? {})},` +
          (bytes ? `"bytes":"${Buffer.from(bytes).toString('base64')}"` : `"args":${json || '{}'}`),
      ),
    drop: (paths) => request(`"t":"drop","paths":${JSON.stringify(paths)}`),
    mayShow: (path) => request(`"t":"asset","path":${JSON.stringify(path)}`),
    launch: (launchArgs, cwd) => write(JSON.stringify({ t: 'launch', args: launchArgs, cwd })),
    pageLoading: () => write('{"t":"load"}'),
    /** Let it write what is unsaved and end; killed if it takes longer than `ms`. */
    async stop(ms = 5000) {
      if (gone) return;
      closing = true;
      child.stdin.end();
      const late = setTimeout(() => child.kill('SIGKILL'), ms);
      await ended;
      clearTimeout(late);
    },
  };
}

module.exports = { lines, startCore, systemEnv };

// Gives the page the bridge it already uses on Windows and macOS (`window.__TAURI_INTERNALS__`, from Tauri's
// scripts/core.js), over Electron's messages. The page gets these functions and nothing else of Electron or Node.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const bridge = {
  invoke: (cmd, json, bytes, headers) => ipcRenderer.invoke('mf:invoke', cmd, json, bytes, headers),
  holdsClose: (holds) => ipcRenderer.send('mf:holds-close', holds),
  onEvent: (fn) => void ipcRenderer.on('mf:event', (_e, name, payload) => fn(name, payload)),
  onChannel: (fn) => void ipcRenderer.on('mf:channel', (_e, id, index, message) => fn(id, index, message)),
};

contextBridge.executeInMainWorld({
  func: (shell) => {
    const callbacks = new Map();
    const listeners = new Map(); // event name → Map(listener id → callback id)
    let nextId = 1;
    const CLOSE = 'tauri://close-requested';

    const internals = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
      callbacks,
      transformCallback(callback, once = false) {
        const id = crypto.getRandomValues(new Uint32Array(1))[0];
        callbacks.set(id, (data) => {
          if (once) callbacks.delete(id);
          return callback?.(data);
        });
        return id;
      },
      unregisterCallback: (id) => void callbacks.delete(id),
      runCallback: (id, data) => callbacks.get(id)?.(data),
      convertFileSrc: (path, protocol = 'asset') => `${protocol}://localhost/${encodeURIComponent(path)}`,
      async invoke(cmd, payload = {}, options) {
        if (cmd === 'plugin:event|listen') {
          const id = nextId++;
          if (!listeners.has(payload.event)) listeners.set(payload.event, new Map());
          listeners.get(payload.event).set(id, payload.handler);
          if (payload.event === CLOSE) shell.holdsClose(true);
          return id;
        }
        if (cmd === 'plugin:event|unlisten') return null; // Done by unregisterListener below.
        const raw = payload instanceof ArrayBuffer || ArrayBuffer.isView(payload) ? new Uint8Array(payload.buffer ?? payload, payload.byteOffset ?? 0, payload.byteLength) : undefined;
        const json = raw ? undefined : JSON.stringify(payload, (_k, v) => (v instanceof Map ? Object.fromEntries(v) : ArrayBuffer.isView(v) ? Array.from(v) : v));
        const headers = options?.headers ? Object.fromEntries(new Headers(options.headers)) : undefined;
        const answer = await shell.invoke(cmd, json, raw, headers);
        if ('err' in answer) throw answer.err;
        return answer.ok;
      },
    };
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: Object.freeze(internals) });
    Object.defineProperty(window, '__TAURI_EVENT_PLUGIN_INTERNALS__', {
      value: Object.freeze({
        unregisterListener(event, id) {
          const of = listeners.get(event);
          const callback = of?.get(id);
          of?.delete(id);
          callbacks.delete(callback);
          if (event === CLOSE) shell.holdsClose(of !== undefined && of.size > 0);
        },
      }),
    });

    shell.onEvent((event, payload) => {
      for (const [id, callback] of [...(listeners.get(event) ?? [])]) internals.runCallback(callback, { event, id, payload });
    });
    shell.onChannel((id, index, message) => internals.runCallback(id, { index, message }));
  },
  args: [bridge],
});

// Files dropped on the window. Their paths come from the File objects the system gave Chromium, never from the page.
const holdsFiles = (e) => e.dataTransfer?.types.includes('Files');
window.addEventListener('dragover', (e) => {
  if (holdsFiles(e)) e.preventDefault();
}, true);
window.addEventListener('drop', (e) => {
  if (!holdsFiles(e)) return;
  const paths = Array.from(e.dataTransfer.files, (f) => webUtils.getPathForFile(f)).filter(Boolean);
  if (!paths.length) return;
  e.preventDefault();
  e.stopPropagation();
  ipcRenderer.send('mf:drop', paths, { x: e.clientX * devicePixelRatio, y: e.clientY * devicePixelRatio });
}, true);

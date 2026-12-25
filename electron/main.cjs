// MarkFlow's window on Linux. The page (../dist) and every command are those of the Windows and macOS app; this file
// only does what Tauri's own window does there: the window, dialogs, the clipboard, drops and the two address schemes.
const { app, BrowserWindow, ClipboardItem, Menu, clipboard, dialog, ipcMain, net, protocol, screen, session } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { startCore, systemEnv } = require('./core.cjs');
const { PAGE, launchArgs, pageFile, savedBounds, typeOf, withExtension } = require('./shell.cjs');

const packed = app.isPackaged;
const root = path.resolve(__dirname, '..');
const DIST = packed ? path.join(process.resourcesPath, 'dist') : path.join(root, 'dist');
const CORE = packed ? path.join(process.resourcesPath, 'markflow-core') : process.env.MARKFLOW_CORE;
const ICON = packed ? path.join(process.resourcesPath, 'icon.png') : path.join(root, 'src-tauri', 'icons', '128x128@2x.png');
const conf = JSON.parse(fs.readFileSync(packed ? path.join(process.resourcesPath, 'tauri.conf.json') : path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const windowConf = conf.app.windows[0];
/** A page that never says it is ready does not keep the window away. */
const REVEAL_AT_LATEST = 3000;

// Electron's own choice would be ~/.config/MarkFlow, where MarkFlow keeps the user's settings.
const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
app.setPath('userData', path.join(dataHome, conf.identifier, 'electron'));
app.setPath('sessionData', path.join(dataHome, conf.identifier, 'electron'));
const PLACE = path.join(app.getPath('userData'), 'window.json');

const args = launchArgs(process.argv.slice(packed ? 1 : 2));

protocol.registerSchemesAsPrivileged([
  { scheme: 'tauri', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
  { scheme: 'asset', privileges: { standard: true, secure: true, stream: true } },
]);

let win = null;
let core = null;
/** The page asks its unsaved-work questions before a close goes ahead. */
let pageHoldsClose = false;
let revealed = false;

const toPage = (channel, ...rest) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...rest);
};
const event = (name, payload) => toPage('mf:event', name, payload);

function reveal() {
  if (revealed || !win) return;
  revealed = true;
  win.show();
}

// ---- What the page may ask of the window. Anything else it names goes to the core, which has its own rules. --------
const WINDOW = {
  'plugin:app|version': () => app.getVersion(),
  'plugin:window|set_title': ({ value }) => win.setTitle(String(value)),
  'plugin:window|minimize': () => win.minimize(),
  'plugin:window|toggle_maximize': () => (win.isMaximized() ? win.unmaximize() : win.maximize()),
  'plugin:window|is_maximized': () => win.isMaximized(),
  'plugin:window|is_fullscreen': () => win.isFullScreen(),
  'plugin:window|set_fullscreen': ({ value }) => win.setFullScreen(value === true),
  'plugin:window|close': () => win.close(),
  'plugin:window|destroy': () => win.destroy(),
  'plugin:clipboard-manager|read_text': () => clipboard.readText(),
  'plugin:clipboard-manager|write_text': ({ text }) => clipboard.writeText(String(text)),
  'plugin:clipboard-manager|write_html': ({ html, altText }) => clipboard.write([new ClipboardItem({ 'text/html': String(html), 'text/plain': String(altText ?? '') })]),
  window_ready: reveal,
};

const fromPage = (e) => win && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame && e.senderFrame.origin === PAGE;

ipcMain.handle('mf:invoke', async (e, cmd, json, bytes, headers) => {
  if (!fromPage(e)) return { err: 'not allowed' };
  try {
    if (Object.hasOwn(WINDOW, cmd)) return { ok: (await WINDOW[cmd](json ? JSON.parse(json) : {})) ?? null };
    if (cmd.startsWith('plugin:')) return { err: `${cmd} is not allowed` };
    return { ok: await core.invoke(cmd, json, bytes, headers) };
  } catch (err) {
    return { err: err instanceof Error ? err.message : err };
  }
});
ipcMain.on('mf:holds-close', (e, holds) => {
  if (fromPage(e)) pageHoldsClose = holds === true;
});
ipcMain.on('mf:drop', async (e, paths, position) => {
  if (!fromPage(e)) return;
  // The core grants the files first; only then does the page hear of them.
  await core.drop(paths).then(() => event('tauri://drag-drop', { paths, position }), () => {});
});

// ---- What the core asks of the window ------------------------------------------------------------------------------
const PICK = { file: ['openFile'], files: ['openFile', 'multiSelections'], folder: ['openDirectory', 'createDirectory'] };

async function showDialog({ dialog: kind, filters, name, dir }) {
  if (kind === 'save') {
    const { canceled, filePath } = await dialog.showSaveDialog(win, { filters, defaultPath: path.join(dir ?? app.getPath('documents'), name ?? '') });
    return canceled ? [] : [withExtension(filePath, filters, fs.existsSync)];
  }
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { filters, properties: PICK[kind] });
  return canceled ? [] : filePaths;
}

async function printPdf({ page, pdf, width, height, margin, headerFooter }) {
  const hidden = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, spellcheck: false } });
  try {
    await hidden.loadFile(page);
    const line = (inner) => `<div style="font-size:8px;width:100%;margin:0 ${margin}in;display:flex;justify-content:space-between">${inner}</div>`;
    const data = await hidden.webContents.printToPDF({
      pageSize: { width, height },
      margins: { top: margin, bottom: margin, left: margin, right: margin },
      printBackground: true,
      displayHeaderFooter: headerFooter,
      headerTemplate: line('<span class="date"></span><span class="title"></span>'),
      footerTemplate: line('<span></span><span><span class="pageNumber"></span>/<span class="totalPages"></span></span>'),
    });
    await fs.promises.writeFile(pdf, data);
    return true;
  } finally {
    hidden.destroy();
  }
}

const ASK = { dialog: showDialog, pdf: printPdf };

// ---- The window ----------------------------------------------------------------------------------------------------
function readPlace() {
  try {
    return JSON.parse(fs.readFileSync(PLACE, 'utf8'));
  } catch {
    return null;
  }
}

function openWindow() {
  const place = readPlace();
  const min = { width: windowConf.minWidth, height: windowConf.minHeight };
  win = new BrowserWindow({
    width: windowConf.width,
    height: windowConf.height,
    ...savedBounds(place, screen.getAllDisplays().map((d) => d.workArea), min),
    minWidth: min.width,
    minHeight: min.height,
    title: windowConf.title,
    icon: ICON,
    frame: false,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, devTools: !packed },
  });
  if (place?.maximized) win.maximize();
  if (place?.maximized && !revealed) win.hide(); // Maximising shows it on some desktops.

  const resized = () => event('tauri://resize', { width: win.getContentSize()[0], height: win.getContentSize()[1] });
  for (const name of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(name, resized);

  win.on('close', (e) => {
    try {
      fs.writeFileSync(PLACE, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
    } catch {
      // The window opens in its default place next time.
    }
    if (pageHoldsClose && !win.webContents.isCrashed()) {
      e.preventDefault();
      event('tauri://close-requested', null);
    }
  });
  win.on('closed', () => {
    win = null;
    void quit();
  });

  const page = win.webContents;
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('will-navigate', (e) => e.preventDefault());
  page.on('will-attach-webview', (e) => e.preventDefault());
  // A page that is there now, not one that was tried: a refused navigation changes nothing.
  page.on('did-navigate', () => {
    pageHoldsClose = false;
    core.pageLoading();
  });
  // The page's text is in recovery: a page that crashed starts again and offers it.
  page.on('render-process-gone', (_e, d) => {
    if (d.reason !== 'clean-exit' && win) page.reload();
  });
  // Tauri moves the window by elements with this attribute; Chromium does it by style.
  page.on('dom-ready', () => {
    void page.insertCSS('[data-tauri-drag-region]{-webkit-app-region:drag} button,input,dialog,[role=dialog],[role=menu],[role=listbox],[role=tooltip]{-webkit-app-region:no-drag}');
  });
  // The browser's own menu, only where the page lets it through: in text (contextMenu.ts).
  page.on('context-menu', (_e, p) => {
    if (!p.isEditable) return;
    Menu.buildFromTemplate([
      { role: 'cut', enabled: p.editFlags.canCut },
      { role: 'copy', enabled: p.editFlags.canCopy },
      { role: 'paste', enabled: p.editFlags.canPaste },
      { type: 'separator' },
      { role: 'selectAll' },
    ]).popup({ window: win });
  });
  void win.loadURL(`${PAGE}/`);
  setTimeout(reveal, REVEAL_AT_LATEST);
}

function serve() {
  protocol.handle('tauri', async (req) => {
    const file = pageFile(DIST, req.url);
    try {
      const body = file && (await fs.promises.readFile(file));
      if (body) return new Response(body, { headers: { 'content-type': typeOf(file), 'content-security-policy': conf.app.security.csp } });
    } catch {
      // Not there.
    }
    return new Response(null, { status: 404 });
  });
  // Pictures beside a document. The core knows which folders the user opened.
  protocol.handle('asset', async (req) => {
    const file = decodeURIComponent(new URL(req.url).pathname.slice(1));
    if (!(await core.mayShow(file).catch(() => false))) return new Response(null, { status: 403 });
    return net.fetch(pathToFileURL(file).href).catch(() => new Response(null, { status: 404 }));
  });
}

let quitting = false;
async function quit() {
  if (quitting) return;
  quitting = true;
  await core?.stop();
  app.exit(0);
}

if (!app.requestSingleInstanceLock({ args })) {
  app.exit(0);
} else {
  // `argv` as Chromium passes it is reordered: the launch's own list comes along instead.
  app.on('second-instance', (_e, _argv, cwd, extra) => {
    core?.launch(extra?.args ?? [], cwd);
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.on('before-quit', (e) => {
    if (quitting) return;
    e.preventDefault();
    if (win) win.close();
    else void quit();
  });
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => void quit());

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_w, _p, answer) => answer(false));
    core = startCore(CORE, args, systemEnv({ ...process.env, MARKFLOW_CHROMIUM: process.versions.chrome }), {
      event,
      channel: (id, index, message) => toPage('mf:channel', id, index, message),
      ask: (what, asked) => ASK[what](asked),
      exit() {
        quitting = true;
        dialog.showErrorBox('MarkFlow has to close', 'A part of MarkFlow stopped working. Your unsaved text was kept, apart from the last few seconds. MarkFlow offers it when you open it again.');
        app.exit(1);
      },
    });
    serve();
    openWindow();
  });
}

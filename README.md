# MarkFlow

<!-- ![MarkFlow: Markdown, written beautifully. The MarkFlow icon and name, its M unwinding into a blue, teal and coral stroke that lands on the editor window.](docs/banners/banner-1-write.png) -->

A fast, quiet Markdown editor for Windows, built with Tauri 2 and Svelte 5. What it is for and how it should feel is in
[PRODUCT.md](PRODUCT.md); the visual system is in [DESIGN.md](DESIGN.md); the architecture and its rulings are in
[docs/MarkFlow_architecture.md](docs/MarkFlow_architecture.md). Each release's records (checkpoint, rulings, build
storage, task reports and reviews) are under [docs/releases/](docs/releases/).

![MarkFlow writing a Markdown document in the Dusk theme, with the Word-style ribbon above the editor](docs/screenshot/01-editor-dusk.png)

## Write and read

<!-- ![Write it. Switch. Read it. A giant MarkFlow M splits one window into Markdown source and the finished page.](docs/banners/banner-2-switch.png) -->

Write with live-styled Markdown: headings, emphasis and lists look like themselves while the syntax stays in the
file. Press **Ctrl+E** to read the same file as a finished page, with tables, Mermaid diagrams and KaTeX maths, or
**Ctrl+\\** to see both side by side.

| Preview | Split view |
|---|---|
| ![The document as a finished page in Preview, with a table, a flowchart and a formula](docs/screenshot/02-preview-dusk.png) | ![Markdown and Preview side by side in the light Dawn theme](docs/screenshot/03-split-dawn.png) |

## Make it yours

<!-- ![Familiar tools. Your colours. Plain files. The MarkFlow mark weaving through the app in the Dusk, Dawn and Linen themes and the Theme Studio.](docs/banners/banner-3-yours.png) -->

A ribbon like Word's, with KeyTips (press **Alt**), a command palette (**Ctrl+Shift+P**), eight built-in themes and
a Theme Studio that builds your own with readable contrast.

| Insert ribbon, Linen theme | Theme Studio |
|---|---|
| ![The Insert ribbon tab in the warm Linen theme](docs/screenshot/04-ribbon-insert-linen.png) | ![Theme Studio building a theme with a live preview](docs/screenshot/05-theme-studio.png) |

| Command palette | About |
|---|---|
| ![The command palette finding the heading commands, with their shortcuts](docs/screenshot/06-command-palette.png) | ![The About page, showing MarkFlow 1.0.0 made by Benedictus RH](docs/screenshot/07-about.png) |

Made by [Benedictus RH](https://github.com/benedictusrey).

## Build prerequisites

- **Windows 10 or 11** (x64). WebView2 comes with Windows 11; the installer fetches it on Windows 10 if missing.
- **Node.js 22+** and npm.
- **Rust** (stable, `x86_64-pc-windows-msvc`) through rustup, with the **MSVC build tools** (Visual Studio Build Tools,
  "Desktop development with C++").
- Everything else is fetched by the build itself (npm packages, crates, and NSIS the first time `npx tauri build` makes
  an installer).

```sh
npm install
```

### Project-local tools (`.tools/`)

Tools that tests and the release build need live in `.tools/` (ignored by git), so nothing is installed system-wide:

| Tool | Used by | Install |
|---|---|---|
| `tauri-driver` | `npm run e2e` | `cargo install tauri-driver --locked --root .tools/cargo` |
| `msedgedriver.exe` | `npm run e2e` | Download the Microsoft Edge WebDriver whose version matches the installed WebView2 runtime (`edge://version` in Edge shows it, or the WebView2 version in *Apps*) and put `msedgedriver.exe` in `.tools/edgedriver/` |
| `cargo-about` | `npm run licences`, release builds | `cargo install cargo-about --locked --features cli --root .tools/cargo` |

`tauri-driver` falls back to `~/.cargo/bin` and `cargo-about` to the `PATH` when they are not in `.tools/cargo/bin`.

## Everyday commands

| Command | What it does |
|---|---|
| `npx tauri dev` | Runs the app with the Vite dev server and hot reload. |
| `npm run check` | Type-checks the front end (`svelte-check`). |
| `npm test` | The process-tree test for the RAM script, the front-end unit tests (Vitest) and the Rust tests (`cargo test`). |
| `npm run e2e` | Builds the debug app (`npx tauri build --debug --no-bundle`) and runs every end-to-end spec through WebdriverIO, `tauri-driver` and `msedgedriver`. `npm run e2e -- --spec tests/e2e/specs/<name>.e2e.ts` runs only the named specs; `-- --no-build` reuses the last debug build. |
| `npm run e2e -- --spec tests/e2e/specs/typing.e2e.ts` | The typing-latency benchmark (keystroke to paint, p95 ≤ 8 ms on a 100 KB document). |
| `npm run ram` | Builds the release exe with `--features isolated-data` and measures the RAM budgets (below). |
| `npm run licences` | Regenerates `src/generated/licences.json` (the third-party licences shown in *About*). |
| `npx tauri build` | The release build: the exe and the NSIS installer in `src-tauri/target/release/bundle/nsis/`. |

`cargo test` rebuilds `src-tauri/target/debug/markflow.exe` **without** the front end. Rebuild it with
`npx tauri build --debug --no-bundle` (or let `npm run e2e` do it) before running end-to-end specs by hand.

Debug builds, and release builds made with `--features isolated-data`, keep settings, recent files, recovery and
history under `%MARKFLOW_DATA_DIR%\MarkFlow` when that variable is set. The e2e harness and the RAM script set it to a
folder under `%TEMP%`, so test runs never touch your own profile, recent list or Jump List. A normal release build
ignores the variable.

## RAM budgets

`npm run ram` checks the four budgets of the architecture (A2) and exits non-zero if one is over:

| Scenario | Budget |
|---|---|
| Idle, a 50 KB document open, 10 s after start | ≤ 120 MB |
| A 1 MB document with Mermaid and KaTeX in Preview, 15 s after switching | ≤ 180 MB |
| Minimised for 30 s | ≤ 60 MB |
| Installer size (if `npx tauri build` has made one) | ≤ 8 MB |

Each figure is the private working set of `markflow.exe` and its whole WebView2 process tree (the median of three
runs; `node scripts/ram.mjs --runs 5` for more, `--only idle,preview` for some). It starts and closes the app itself;
don't use the machine heavily while it runs. `scripts/measure-ram.ps1` measures one run and refuses an exe that does not
honour `MARKFLOW_DATA_DIR`.

## Release

```sh
npx tauri build
```

makes `src-tauri/target/release/markflow.exe` and `src-tauri/target/release/bundle/nsis/MarkFlow_<version>_x64-setup.exe`:
a per-user NSIS installer that associates `.md`, `.markdown`, `.mdown` and `.mkd` with MarkFlow, offers MarkFlow in
the *Open with* list of `.txt` files (without taking the association), and fetches WebView2 through Microsoft's small
bootstrapper if it is missing. The build runs `scripts/licences.mjs` first and fails without `cargo-about`.

### Updates (opt-in)

The updater is wired in (`tauri-plugin-updater`) but ships switched off: the repository holds **no update endpoint and
no signing key**, so *Help → Check for updates* says "Not available yet" and the *Check for updates when MarkFlow
starts* preference is greyed out. To publish signed updates:

1. Generate a key pair once, and keep the private key out of the repository:

   ```sh
   npx tauri signer generate -w %USERPROFILE%\.tauri\markflow.key
   ```

   It prints the public key. Back up the private key and its password; losing them means existing installs can no
   longer verify updates.

2. Put the public key and your endpoint in a separate config file that you keep next to the build, not in
   `tauri.conf.json` (for example `src-tauri/tauri.updater.conf.json`, git-ignored):

   ```json
   {
     "bundle": { "createUpdaterArtifacts": true },
     "plugins": {
       "updater": {
         "pubkey": "<the public key printed above>",
         "endpoints": ["https://updates.example.com/markflow/{{target}}/{{arch}}/{{current_version}}"]
       }
     }
   }
   ```

   Endpoints must be HTTPS. The endpoint returns Tauri's update JSON (`version`, `notes`, `pub_date`, and per platform
   a `url` and the `signature` from the `.sig` file the build writes).

3. Build with the private key in the environment and the extra config merged in:

   ```sh
   set TAURI_SIGNING_PRIVATE_KEY_PATH=%USERPROFILE%\.tauri\markflow.key
   set TAURI_SIGNING_PRIVATE_KEY_PASSWORD=<its password>
   npx tauri build --config src-tauri/tauri.updater.conf.json
   ```

   Upload the installer and its `.sig` to where the endpoint points.

With a public key and an endpoint in the build, *Check for updates* is enabled. MarkFlow never checks on its own unless
the user turns on *Check for updates when MarkFlow starts*; every download is verified against the public key before it
is installed, and requests require TLS 1.2 or newer.

## Linux notes

MarkFlow targets Windows; the Linux build compiles but is not tested in CI. On Linux you need, besides Tauri's
[Linux prerequisites](https://tauri.app/start/prerequisites/) (WebKitGTK 4.1 and friends):

- **OpenSSL** development headers (`libssl-dev` on Debian/Ubuntu, `openssl-devel` on Fedora): AI requests and the
  updater use the system TLS library (`native-tls`).
- A **Hunspell dictionary** for spelling suggestions, read through the `spellbook` crate: `en_US.aff` and `en_US.dic`
  from the app's `dictionaries/` resources, or from `/usr/share/hunspell` or `/usr/share/myspell` (the `hunspell-en-us`
  package). Without one, spelling suggestions are simply off.
- A Secret Service provider (GNOME Keyring or KWallet) to store AI API keys.

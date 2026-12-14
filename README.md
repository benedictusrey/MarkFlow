<div align="center">

<img src="icon/MarkFlow_icon_app.png" alt="MarkFlow icon" width="112" height="112">

# MarkFlow

**Markdown, written beautifully.**

A calm, fast Markdown editor for Windows: write with live styling and a ribbon you already know,<br>
then read the same file as a finished page. Your notes stay plain `.md` files.

[![Version 1.0.0](https://img.shields.io/badge/version-1.0.0-6D8BFF?style=flat-square)](../../releases)
[![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-0E1320?style=flat-square&logo=windows&logoColor=white)](#install)
[![Built with Tauri 2](https://img.shields.io/badge/Tauri-2-4FC8B8?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app)
[![Svelte 5](https://img.shields.io/badge/Svelte-5-F08A7E?style=flat-square&logo=svelte&logoColor=white)](https://svelte.dev)
[![Rust](https://img.shields.io/badge/Rust-stable-0E1320?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org)
[![Licence: GPL-3.0 or later](https://img.shields.io/badge/licence-GPL--3.0--or--later-6D8BFF?style=flat-square)](LICENSE)
[![Offline first, no telemetry](https://img.shields.io/badge/privacy-offline%20first%2C%20no%20telemetry-4FC8B8?style=flat-square)](#privacy-and-security)

**[Download for Windows](../../releases/latest)** &nbsp;&nbsp;
[Features](#features) &nbsp;&nbsp;
[Shortcuts](#keyboard-shortcuts) &nbsp;&nbsp;
[Privacy](#privacy-and-security) &nbsp;&nbsp;
[Build it yourself](#build-from-source)

</div>

<!-- ![MarkFlow: Markdown, written beautifully. The MarkFlow icon and name, its M unwinding into a blue, teal and coral stroke that lands on the editor window.](docs/banners/banner-1-write.png) -->

![MarkFlow writing a Markdown document in the Dusk theme, with the Word-style ribbon above the editor](docs/screenshot/01-editor-dusk.png)

## Why MarkFlow

Most Markdown editors ask you to choose: a plain text box that is fast but bare, or a rich editor that hides your
file behind its own format. MarkFlow is my answer to that. It gives you the discoverability of Word (a ribbon,
menus, KeyTips) on top of files that stay **plain Markdown**, saved exactly as you wrote them.

- **Plain files are sacred.** A file you open and don't change saves back byte for byte, in its own encoding and
  line endings. MarkFlow never rewrites what you didn't touch.
- **Fast before fancy.** It is a native Windows app built on Tauri and Rust, not a browser in a box. Every feature
  has a speed and memory budget, checked by the test suite.
- **Help without nagging.** Suggestions are quiet by default, appear only when you pause, and are easy to turn off.
- **Everything by keyboard.** Every command has a place in the ribbon, the command palette and the keyboard.
- **Offline by default.** It works with no internet at all. Nothing is sent anywhere unless you ask for it.

## Features

### Write and read

<!-- ![Write it. Switch. Read it. A giant MarkFlow M splits one window into Markdown source and the finished page.](docs/banners/banner-2-switch.png) -->

Write with **live-styled Markdown**: headings, bold, lists and tasks look like themselves while the syntax stays in
the file. Press **Ctrl+E** to read the same file as a finished page, or **Ctrl+\\** to see both side by side.

| Preview | Split view |
|---|---|
| ![The document as a finished page in Preview, with a table, a flowchart and a formula](docs/screenshot/02-preview-dusk.png) | ![Markdown and Preview side by side in the light Dawn theme](docs/screenshot/03-split-dawn.png) |

- **GitHub-flavoured Markdown:** tables, task lists, footnotes, strikethrough, alerts (`> [!TIP]`) and front matter.
- **Diagrams and maths:** Mermaid flowcharts, sequence and Gantt diagrams, and KaTeX formulas, loaded only when a
  document uses them.
- **Smart editing:** lists continue on Enter, tables line themselves up, pasted web pages turn into Markdown, and
  pasted images are saved next to your document.
- **Outline and Explorer:** jump to any heading, drag a heading to move its whole section, open a folder and search
  across it.
- **Export:** HTML, PDF and Word (`.docx`), plus print with a proper print layout.

### Make it yours

<!-- ![Familiar tools. Your colours. Plain files. The MarkFlow mark weaving through the app in the Dusk, Dawn and Linen themes and the Theme Studio.](docs/banners/banner-3-yours.png) -->

A ribbon like Word's, with KeyTips (press **Alt**), a command palette (**Ctrl+Shift+P**), eight built-in themes and a
**Theme Studio** that builds your own and keeps every colour readable.

| Insert ribbon, Linen theme | Theme Studio |
|---|---|
| ![The Insert ribbon tab in the warm Linen theme](docs/screenshot/04-ribbon-insert-linen.png) | ![Theme Studio building a theme with a live preview](docs/screenshot/05-theme-studio.png) |

- **Eight themes:** Dusk and Dawn (they can follow Windows light and dark mode), Linen, Graphite, Tidewater, Fjord,
  and high-contrast dark and light.
- **Theme Studio:** pick an accent colour and MarkFlow builds the rest, checking contrast on every pair. You can also
  import a VS Code theme, and export yours to share.
- **Focus:** focus mode, typewriter scrolling, full screen and a readable line width.

### Quiet help

- **Spelling** through Windows' own spell checker, and **Markdown checks** for broken links, missing image
  descriptions and skipped heading levels, each with a one-click fix.
- **Completions** for links, headings, images, code languages and emoji, only after you type `[`, `](`, `![` or a
  code fence, never on plain prose.
- **Optional AI assistance** (off until you set it up): rewrite, shorten, translate, summarise or continue writing,
  with your choice of provider: Anthropic (Claude), OpenAI, Google Gemini, OpenRouter, a local model through Ollama
  or LM Studio, or any compatible endpoint. Every change arrives as a card you accept or discard.

### Never lose work

- **Safe saving:** MarkFlow writes to a temporary file and swaps it in, so a failed save never damages your file.
- **Crash recovery:** unsaved documents, even untitled ones, come back after a crash or a Windows restart.
- **Version history:** a local snapshot on every save, which you can compare with and restore.
- **Changed on disk:** if another app edits your file, MarkFlow reloads it, or asks first when you have unsaved
  changes.

| Command palette | About |
|---|---|
| ![The command palette finding the heading commands, with their shortcuts](docs/screenshot/06-command-palette.png) | ![The About page, showing MarkFlow 1.0.0 made by Benedictus RH](docs/screenshot/07-about.png) |

## Install

1. Download `MarkFlow_<version>_x64-setup.exe` from the **[latest release](../../releases/latest)**.
2. Run it. It installs for your user only (no administrator rights needed), and fetches Microsoft WebView2 if your
   PC doesn't have it yet (Windows 11 already does).
3. Open any `.md` file with MarkFlow. The installer registers `.md`, `.markdown`, `.mdown` and `.mkd`, and adds
   MarkFlow to *Open with* for `.txt` without taking over that file type.

> [!NOTE]
> The installer is not code-signed yet, so Windows SmartScreen may say *"Windows protected your PC"*. Choose
> **More info**, check that the file came from this repository's Releases page, then **Run anyway**. To confirm the
> download is intact, compare its SHA-256 with the one listed in the release notes:
>
> ```powershell
> Get-FileHash .\MarkFlow_1.0.0_x64-setup.exe -Algorithm SHA256
> ```

**Requirements:** Windows 10 (version 1809 or later) or Windows 11, 64-bit.

## Keyboard shortcuts

| Action | Shortcut |
|---|---|
| Switch between Markdown and Preview | **Ctrl+E** |
| Split view (both side by side) | **Ctrl+\\** |
| Search commands | **Ctrl+Shift+P** or **Alt+Q** |
| Show KeyTips on the ribbon | **Alt** |
| Quick open a file | **Ctrl+P** |
| New, open, save, save as | **Ctrl+N**, **Ctrl+O**, **Ctrl+S**, **Ctrl+Shift+S** |
| Heading 1 to 6 | **Ctrl+1** to **Ctrl+6** |
| Insert a link | **Ctrl+K** |
| Find, replace, go to line | **Ctrl+F**, **Ctrl+H**, **Ctrl+G** |
| Explorer, Outline | **Ctrl+Shift+E**, **Ctrl+Shift+O** |
| Suggestions pane, next suggestion | **Ctrl+Shift+R**, **F8** |
| Quick fix at the cursor | **Ctrl+.** |
| Preferences | **Ctrl+,** |
| Full screen | **F11** |

The full list, searchable and printable, is under *Help → Keyboard shortcuts*, and you can change any shortcut in
*Preferences*.

## Privacy and security

MarkFlow is built to be trusted with your writing:

- **No telemetry, no account.** MarkFlow never collects usage data and never asks you to sign in.
- **Offline by default.** It only goes online for things you turn on: AI assistance, update checks (off until you
  opt in), and images in your documents that point to the web (you can block those in *Preferences*).
- **Your AI keys stay in Windows.** API keys are stored in Windows Credential Manager, never in a settings file and
  never in the app's web view. Requests leave from the app's Rust core over HTTPS.
- **You see what AI sees.** The first time you use a provider, MarkFlow shows exactly what will be sent. Only the
  selection or paragraph you're working on is sent, and any document can be marked *Never send to AI*.
- **Safe previews.** HTML inside Markdown is cleaned before it is shown: no scripts, no event handlers, no
  `javascript:` links. Links open in your browser only after their address is checked.
- **Signed updates.** When updates are enabled, every download is verified against the project's public key before
  it is installed.

**Found a security problem?** Please don't open a public issue. Report it privately through
**[Security → Report a vulnerability](../../security/advisories/new)** on this repository, and I will reply there.
The full policy is in [SECURITY.md](SECURITY.md).

## Build from source

<details>
<summary><b>Prerequisites</b></summary>

- **Windows 10 or 11** (x64). WebView2 comes with Windows 11; the installer fetches it on Windows 10 if missing.
- **Node.js 22+** and npm.
- **Rust** (stable, `x86_64-pc-windows-msvc`) through rustup, with the **MSVC build tools** (Visual Studio Build
  Tools, "Desktop development with C++").
- Everything else is fetched by the build itself (npm packages, crates, and NSIS the first time `npx tauri build`
  makes an installer).

```powershell
npm install
npx tauri dev
```

#### Project-local tools (`.tools/`)

Tools that tests and the release build need live in `.tools/` (ignored by git), so nothing is installed system-wide:

| Tool | Used by | Install |
|---|---|---|
| `tauri-driver` | `npm run e2e` | `cargo install tauri-driver --locked --root .tools/cargo` |
| `msedgedriver.exe` | `npm run e2e` | Download the Microsoft Edge WebDriver whose version matches the installed WebView2 runtime (`edge://version` in Edge shows it, or the WebView2 version in *Apps*) and put `msedgedriver.exe` in `.tools/edgedriver/` |
| `cargo-about` | `npm run licences`, release builds | `cargo install cargo-about --locked --features cli --root .tools/cargo` |

`tauri-driver` falls back to `~/.cargo/bin` and `cargo-about` to the `PATH` when they are not in `.tools/cargo/bin`.

</details>

<details>
<summary><b>Everyday commands</b></summary>

| Command | What it does |
|---|---|
| `npx tauri dev` | Runs the app with the Vite dev server and hot reload. |
| `npm run check` | Type-checks the front end (`svelte-check`). |
| `npm test` | The process-tree test for the RAM script, the front-end unit tests (Vitest) and the Rust tests (`cargo test`). |
| `npm run e2e` | Builds the debug app (`npx tauri build --debug --no-bundle`) and runs every end-to-end spec through WebdriverIO, `tauri-driver` and `msedgedriver`. `npm run e2e -- --spec tests/e2e/specs/<name>.e2e.ts` runs only the named specs; `-- --no-build` reuses the last debug build. |
| `npm run e2e -- --spec tests/e2e/specs/typing.e2e.ts` | The typing-latency benchmark (keystroke to paint, p95 ≤ 8 ms on a 100 KB document). |
| `npm run e2e -- --spec tests/e2e/screenshots/readme-shots.e2e.ts` | Retakes the README screenshots into `docs/screenshot/`. |
| `npm run ram` | Builds the release exe with `--features isolated-data` and measures the RAM budgets (below). |
| `npm run licences` | Regenerates `src/generated/licences.json` (the third-party licences shown in *About*). |
| `npx tauri build` | The release build: the exe and the NSIS installer in `src-tauri/target/release/bundle/nsis/`. |

`cargo test` rebuilds `src-tauri/target/debug/markflow.exe` **without** the front end. Rebuild it with
`npx tauri build --debug --no-bundle` (or let `npm run e2e` do it) before running end-to-end specs by hand.

Debug builds, and release builds made with `--features isolated-data`, keep settings, recent files, recovery and
history under `%MARKFLOW_DATA_DIR%\MarkFlow` when that variable is set. The e2e harness and the RAM script set it to
a folder under `%TEMP%`, so test runs never touch your own profile, recent list or Jump List. A normal release build
ignores the variable.

A debug build takes tens of gigabytes; [docs/releases/v1.0.0/MarkFlow_debug-v1.0.0.md](docs/releases/v1.0.0/MarkFlow_debug-v1.0.0.md)
explains what it holds and how to clean it.

</details>

<details>
<summary><b>RAM budgets</b></summary>

`npm run ram` checks the four budgets of the architecture (A2) and exits non-zero if one is over:

| Scenario | Budget |
|---|---|
| Idle, a 50 KB document open, 10 s after start | ≤ 120 MB |
| A 1 MB document with Mermaid and KaTeX in Preview, 15 s after switching | ≤ 180 MB |
| Minimised for 30 s | ≤ 60 MB |
| Installer size (if `npx tauri build` has made one) | ≤ 8 MB |

Each figure is the private working set of `markflow.exe` and its whole WebView2 process tree (the median of three
runs; `node scripts/ram.mjs --runs 5` for more, `--only idle,preview` for some). It starts and closes the app
itself; don't use the machine heavily while it runs. `scripts/measure-ram.ps1` measures one run and refuses an exe
that does not honour `MARKFLOW_DATA_DIR`.

</details>

<details>
<summary><b>Release and signed updates</b></summary>

```powershell
npx tauri build
```

makes `src-tauri/target/release/markflow.exe` and
`src-tauri/target/release/bundle/nsis/MarkFlow_<version>_x64-setup.exe`: a per-user NSIS installer that associates
`.md`, `.markdown`, `.mdown` and `.mkd` with MarkFlow, offers MarkFlow in the *Open with* list of `.txt` files
(without taking the association), and fetches WebView2 through Microsoft's small bootstrapper if it is missing. The
build runs `scripts/licences.mjs` first and fails without `cargo-about`.

When you publish a release, list the installer's SHA-256 (`Get-FileHash <file> -Algorithm SHA256`) in the release
notes, so people can check their download.

#### Updates (opt-in)

The updater is wired in (`tauri-plugin-updater`) but ships switched off: the repository holds **no update endpoint
and no signing key**, so *Help → Check for updates* says "Not available yet" and the *Check for updates when
MarkFlow starts* preference is greyed out. To publish signed updates:

1. Generate a key pair once, and keep the private key out of the repository:

   ```powershell
   npx tauri signer generate -w $env:USERPROFILE\.tauri\markflow.key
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

   Endpoints must be HTTPS. The endpoint returns Tauri's update JSON (`version`, `notes`, `pub_date`, and per
   platform a `url` and the `signature` from the `.sig` file the build writes).

3. Build with the private key in the environment and the extra config merged in:

   ```powershell
   $env:TAURI_SIGNING_PRIVATE_KEY_PATH = "$env:USERPROFILE\.tauri\markflow.key"
   $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<its password>"
   npx tauri build --config src-tauri/tauri.updater.conf.json
   ```

   Upload the installer and its `.sig` to where the endpoint points.

With a public key and an endpoint in the build, *Check for updates* is enabled. MarkFlow never checks on its own
unless the user turns on *Check for updates when MarkFlow starts*; every download is verified against the public key
before it is installed, and requests require TLS 1.2 or newer.

</details>

<details>
<summary><b>Linux notes</b></summary>

MarkFlow targets Windows; the Linux build compiles but is not tested in CI. On Linux you need, besides Tauri's
[Linux prerequisites](https://tauri.app/start/prerequisites/) (WebKitGTK 4.1 and friends):

- **OpenSSL** development headers (`libssl-dev` on Debian/Ubuntu, `openssl-devel` on Fedora): AI requests and the
  updater use the system TLS library (`native-tls`).
- A **Hunspell dictionary** for spelling suggestions, read through the `spellbook` crate: `en_US.aff` and
  `en_US.dic` from the app's `dictionaries/` resources, or from `/usr/share/hunspell` or `/usr/share/myspell` (the
  `hunspell-en-us` package). Without one, spelling suggestions are simply off.
- A Secret Service provider (GNOME Keyring or KWallet) to store AI API keys.

</details>

## How it's built

| Layer | Technology |
|---|---|
| App shell | [Tauri 2](https://tauri.app) with the system WebView2, so the installer stays small |
| Core | Rust: files, Markdown rendering ([comrak](https://github.com/kivikakk/comrak)), HTML cleaning, spelling, export, AI requests |
| Interface | [Svelte 5](https://svelte.dev) and TypeScript, with no UI kit or CSS framework |
| Editor | [CodeMirror 6](https://codemirror.net) |
| Diagrams and maths | [Mermaid](https://mermaid.js.org) and [KaTeX](https://katex.org), loaded on demand |
| Tests | Vitest, `cargo test`, and WebdriverIO end-to-end tests against the real app |

The product brief is in [PRODUCT.md](PRODUCT.md), the visual system ("Night current") in [DESIGN.md](DESIGN.md), and
the full architecture with its decisions in [docs/MarkFlow_architecture.md](docs/MarkFlow_architecture.md). Each
release's records (checkpoint, rulings, build storage, reviews) are under [docs/releases/](docs/releases/).

## Feedback and contributing

- **Found a bug or have an idea?** [Open an issue](../../issues/new). *File → About → Copy diagnostics* copies
  your version details (never your file names or text) so you can paste them in.
- **Like MarkFlow?** A star on this repository helps other people find it.
- **Want to contribute?** Open an issue first to talk it through, then send a pull request. Please run `npm test`
  and `npm run check` before you do.

## License

MarkFlow is free software, released under the **[GNU General Public License v3.0 or later](LICENSE)** (GPL-3.0-or-later).

In plain words: you can use MarkFlow for anything, study its code, change it and share it, including your changed
versions. If you share a changed version, you must share its source code under the same licence and keep the
copyright notice. You may also use any later version of the GPL that the Free Software Foundation publishes. It
comes with no warranty.

Copyright © 2026 Benedictus RH.

The third-party software MarkFlow is built from keeps its own licences, listed in the app under *File → About →
Third-party licences*.

## Author

<table>
  <tr>
    <td><a href="https://github.com/benedictusrey"><img src="https://github.com/benedictusrey.png?size=160" width="80" height="80" alt="Benedictus RH on GitHub"></a></td>
    <td>
      <b>Benedictus RH</b><br>
      Designed and built MarkFlow.<br>
      <a href="https://github.com/benedictusrey">github.com/benedictusrey</a>
    </td>
  </tr>
</table>

<div align="center">
<sub>MarkFlow: write in Markdown, read it beautifully.</sub>
</div>

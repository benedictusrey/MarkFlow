<div align="center">

![MarkFlow: Markdown, written beautifully. A calm, native Markdown editor for Windows, with a ribbon you already know.](docs/banners/banner-1-write.jpg)

**A calm, fast Markdown editor for Windows, macOS and Linux.**<br>
Write with live styling and a ribbon you already know, then read the same file as a finished page.<br>
Your notes stay plain `.md` files, saved exactly as you wrote them.

[![Version 1.1.0](https://img.shields.io/badge/version-1.1.0-6D8BFF?style=flat-square)](../../releases)
[![Windows, macOS and Linux](https://img.shields.io/badge/platforms-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-0E1320?style=flat-square)](#install)
[![Licence: GPL-3.0 or later](https://img.shields.io/badge/licence-GPL--3.0--or--later-6D8BFF?style=flat-square)](LICENSE)
[![Offline first, no telemetry](https://img.shields.io/badge/privacy-offline%20first%2C%20no%20telemetry-4FC8B8?style=flat-square)](#privacy-and-security)
[![Built with Tauri 2, Rust and Svelte 5](https://img.shields.io/badge/built%20with-Tauri%202%20%C2%B7%20Rust%20%C2%B7%20Svelte%205-F08A7E?style=flat-square)](#how-its-built)

### [Download for Windows, macOS and Linux](../../releases/latest)

[Why MarkFlow](#why-markflow) &nbsp;·&nbsp; [Features](#features) &nbsp;·&nbsp; [Install](#install) &nbsp;·&nbsp;
[Shortcuts](#keyboard-shortcuts) &nbsp;·&nbsp; [Privacy](#privacy-and-security) &nbsp;·&nbsp;
[Build from source](#build-from-source) &nbsp;·&nbsp; [License](#license)

</div>

## Why MarkFlow

Markdown editors usually make you choose: a plain text box that is fast but bare, or a rich editor that hides your
file behind its own format. MarkFlow gives you both halves. You get the discoverability of Word (a ribbon, menus and
KeyTips) on top of files that stay **plain Markdown**, which any other editor, Git or GitHub can read.

![Everything you need, nothing in the way: the command palette, a finished page with a table and a flowchart, the Insert ribbon in the Linen theme, and MarkFlow's principles.](docs/banners/banner-4-overview.jpg)

### Principles

| | |
|---|---|
| **Plain files are sacred** | A file you open and don't change saves back byte for byte, in its own encoding and line endings. |
| **Fast before fancy** | A native desktop app on Tauri and Rust, not a browser in a box. Every feature has a speed and memory budget, checked by the tests. |
| **Help without nagging** | Suggestions wait until you pause, never interrupt, and switch off in one click. |
| **Everything by keyboard** | Every command is in the ribbon, the command palette and a shortcut. |
| **Offline by default** | Nothing leaves your PC unless you turn it on. |

## Features

### Write it. Switch. Read it.

![Write it. Switch. Read it. The same document as Markdown on the left and as a finished page on the right.](docs/banners/banner-2-switch.jpg)

- **Live styling.** Headings, bold, lists and tasks look like themselves as you type, and the Markdown stays in the
  file.
- **One switch.** **Ctrl+E** turns the file into a finished page; **Ctrl+\\** shows both side by side, scrolling
  together.
- **Rich Markdown.** GitHub-flavoured tables, task lists, footnotes and alerts, front matter, Mermaid diagrams and
  KaTeX maths.
- **Smart editing.** Lists continue on Enter, tables align themselves, web pages paste as Markdown, and pasted images
  are saved next to your document.
- **Find your way.** Outline (drag a heading to move its whole section), Explorer, folder search and quick open
  (**Ctrl+P**).
- **Your files in order.** Pin tabs, reopen what you closed, and move, duplicate, filter and sort files in the
  Explorer, with favourites at the top.
- **Quick Parts.** Keep text you use often under a name and insert it, with the date, time or title filled in.
- **Word in, Word out.** Open a `.docx` as Markdown, and export to Word, HTML or PDF (on Windows), or print.

### Familiar tools. Your colours. Plain files.

![Familiar tools, your colours, plain files: MarkFlow in the Dusk, Linen and Dawn themes and the Theme Studio.](docs/banners/banner-3-yours.jpg)

- **A ribbon you already know,** with KeyTips (**Alt**) and a command palette (**Ctrl+Shift+P** or **Alt+Q**).
- **Eight built-in themes:** Dusk, Dawn, Linen, Graphite, Tidewater, Fjord, and high-contrast dark and light. Dusk
  and Dawn can follow Windows light and dark mode.
- **Theme Studio** builds a theme from one accent colour, checks the contrast of every colour pair, and imports VS
  Code themes.
- **Your page:** page view, page width, text size, line spacing, fonts, and compact or comfortable controls.
- **Focus** mode, typewriter scrolling, full screen and a readable line width.
- **Your shortcuts:** change any of them in *Preferences*.

### Quiet help, on your terms

- **Spelling** through your system's own spell checker (Windows and Linux; macOS comes later), and **Markdown
  checks** (broken links, missing image descriptions, skipped heading levels) with one-click fixes.
- **Completions** for links, headings, images, code languages and emoji, only after Markdown syntax such as `[` or
  `](`, never on plain prose.
- **Optional AI**, off until you set it up: rewrite, shorten, translate, summarise or continue writing. Use Anthropic
  (Claude), OpenAI, Google Gemini, OpenRouter, a local model in Ollama or LM Studio, or any compatible endpoint.
  Every change arrives as a card you accept or discard.

### Never lose work

- **Safe saving:** MarkFlow writes a temporary file and swaps it in, so a failed save can't damage your file.
- **Crash recovery:** unsaved documents, even untitled ones, come back after a crash or a restart.
- **AutoSave,** if you want it: a second after you stop typing, or when you leave the document.
- **Where you left off:** MarkFlow opens with the files you had open, or empty if you prefer.
- **Version history:** local snapshots of your saves, to compare with and restore.
- **Changed on disk:** edits made by other apps reload automatically, or MarkFlow asks first if you have unsaved
  changes.

### Screenshots

<details>
<summary><b>Show six screenshots</b></summary>
<br>

| Writing in Markdown, Dusk | Reading in Preview |
|---|---|
| ![The Markdown editor in the Dusk theme](docs/screenshot/01-editor-dusk.png) | ![The same document as a finished page in Preview](docs/screenshot/02-preview-dusk.png) |
| **Split view, Dawn** | **Insert ribbon, Linen** |
| ![Markdown and Preview side by side in the light Dawn theme](docs/screenshot/03-split-dawn.png) | ![The Insert ribbon in the warm Linen theme](docs/screenshot/04-ribbon-insert-linen.png) |
| **Theme Studio** | **Command palette** |
| ![Theme Studio building a theme with a live preview and contrast checks](docs/screenshot/05-theme-studio.png) | ![The command palette finding the heading commands, with their shortcuts](docs/screenshot/06-command-palette.png) |

</details>

## Install

Every release has one installer per system on the **[latest release](../../releases/latest)** page.

| System | Download | Runs on |
|---|---|---|
| Windows | `MarkFlow_1.1.0_x64-setup.exe` | Windows 10 (1809 or later) and 11, 64-bit; ARM PCs through emulation |
| macOS | `MarkFlow_1.1.0_universal.dmg` | macOS 11 Big Sur or later, Apple silicon and Intel |
| Linux | `MarkFlow_1.1.0_amd64.AppImage` | Most 64-bit distributions from 2022 on (Ubuntu 22.04, Fedora 36, Debian 12 and newer) |

### Windows

1. Run `MarkFlow_1.1.0_x64-setup.exe`. It installs for your user only, with no administrator rights, and fetches
   Microsoft WebView2 if your PC doesn't have it (Windows 11 already does).
2. Open any Markdown file. MarkFlow registers `.md`, `.markdown`, `.mdown` and `.mkd`, and appears in *Open with* for
   `.txt` without taking it over.

The installer isn't code-signed yet, so Windows SmartScreen may say *"Windows protected your PC"*. Choose
**More info**, then **Run anyway**.

### macOS

1. Open `MarkFlow_1.1.0_universal.dmg` and drag **MarkFlow** into **Applications**.
2. Open it once. The app isn't notarised by Apple yet, so macOS refuses the first launch. Go to **System Settings →
   Privacy & Security**, scroll down and choose **Open Anyway** next to MarkFlow. If macOS says the app "is damaged"
   instead, run this once in Terminal:

   ```bash
   xattr -dr com.apple.quarantine /Applications/MarkFlow.app
   ```

### Linux

1. Make the AppImage executable and run it:

   ```bash
   chmod +x MarkFlow_1.1.0_amd64.AppImage
   ./MarkFlow_1.1.0_amd64.AppImage
   ```

2. On Ubuntu 22.04 and later, AppImages need FUSE 2 once: `sudo apt install libfuse2` (`libfuse2t64` on 24.04).

### Check your download

> [!NOTE]
> Each release lists the SHA-256 of every file in `SHA256SUMS.txt`. Compare yours before you install:
>
> ```powershell
> Get-FileHash .\MarkFlow_1.1.0_x64-setup.exe -Algorithm SHA256   # Windows
> ```
>
> ```bash
> shasum -a 256 MarkFlow_1.1.0_universal.dmg                      # macOS
> sha256sum MarkFlow_1.1.0_amd64.AppImage                         # Linux
> ```

## Keyboard shortcuts

| Action | Shortcut | | Action | Shortcut |
|---|---|---|---|---|
| Markdown ↔ Preview | **Ctrl+E** | | Find, replace | **Ctrl+F**, **Ctrl+H** |
| Split view | **Ctrl+\\** | | Go to line | **Ctrl+G** |
| Search commands | **Ctrl+Shift+P**, **Alt+Q** | | Explorer, Outline | **Ctrl+Shift+E**, **Ctrl+Shift+O** |
| Ribbon KeyTips | **Alt** | | Suggestions, next one | **Ctrl+Shift+R**, **F8** |
| Quick open | **Ctrl+P** | | Quick fix | **Ctrl+.** |
| Heading 1 to 6 | **Ctrl+1** to **Ctrl+6** | | Preferences | **Ctrl+,** |
| Insert link | **Ctrl+K** | | Full screen | **F11** |

On macOS, **Ctrl** in these shortcuts is **⌘** and **Alt** is **⌥**. Every shortcut is listed, searchable and
printable, under *Help → Keyboard shortcuts*.

## Privacy and security

### What MarkFlow promises

- **No telemetry, no account.** MarkFlow collects nothing and never asks you to sign in.
- **Offline by default.** It goes online only for what you turn on: AI, update checks (off until you opt in), and
  web images inside your documents (which you can block in *Preferences*).
- **Your AI keys stay in the system keychain** (Windows Credential Manager, macOS Keychain or the Linux Secret
  Service), never in a settings file and never in the app's web view.
  Requests leave from the Rust core over HTTPS.
- **You see what AI sees.** The first use of a provider shows exactly what will be sent; only the selection or
  paragraph you're working on goes, and any document can be marked *Never send to AI*.
- **Safe previews.** HTML in Markdown is cleaned (no scripts, no event handlers, no `javascript:` links), and links
  are checked before they open in your browser.
- **Signed updates.** When updates are enabled, every download is verified against the project's public key.

### Reporting a vulnerability

Found a security problem? Please report it privately through
**[Security → Report a vulnerability](../../security/advisories/new)**, not in a public issue. See
[SECURITY.md](SECURITY.md).

## Build from source

### Prerequisites (Windows)

- **Windows 10 or 11** (x64). WebView2 comes with Windows 11; the installer fetches it on Windows 10 if missing.
- **Node.js 22+** and npm.
- **Rust** (stable, `x86_64-pc-windows-msvc`) through rustup, with the **MSVC build tools** (Visual Studio Build
  Tools, "Desktop development with C++").
- Everything else is fetched by the build itself (npm packages, crates, and NSIS the first time `npx tauri build`
  makes an installer).

### Quick start

```powershell
npm install
npx tauri dev
```

### Project-local tools

Tools that tests and the release build need live in `.tools/` (ignored by git), so nothing is installed system-wide:

| Tool | Used by | Install |
|---|---|---|
| `tauri-driver` | `npm run e2e` | `cargo install tauri-driver --locked --root .tools/cargo` |
| `msedgedriver.exe` | `npm run e2e` | Download the Microsoft Edge WebDriver whose version matches the installed WebView2 runtime (`edge://version` in Edge shows it, or the WebView2 version in *Apps*) and put `msedgedriver.exe` in `.tools/edgedriver/` |
| `cargo-about` | `npm run licences`, release builds | `cargo install cargo-about --locked --features cli --root .tools/cargo` |

`tauri-driver` falls back to `~/.cargo/bin` and `cargo-about` to the `PATH` when they are not in `.tools/cargo/bin`.

### Everyday commands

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

### Debug builds and test data

`cargo test` rebuilds `src-tauri/target/debug/markflow.exe` **without** the front end. Rebuild it with
`npx tauri build --debug --no-bundle` (or let `npm run e2e` do it) before running end-to-end specs by hand.

Debug builds, and release builds made with `--features isolated-data`, keep settings, recent files, recovery and
history under `%MARKFLOW_DATA_DIR%\MarkFlow` when that variable is set. The e2e harness and the RAM script set it to
a folder under `%TEMP%`, so test runs never touch your own profile, recent list or Jump List. A normal release build
ignores the variable.

A debug build takes tens of gigabytes; [docs/releases/v1.0.0/MarkFlow_debug-v1.0.0.md](docs/releases/v1.0.0/MarkFlow_debug-v1.0.0.md)
explains what it holds and how to clean it.

### RAM budgets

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

### Release build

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

### Signed updates (opt-in)

The updater is wired in (`tauri-plugin-updater`) but ships switched off: the repository holds **no update endpoint
and no signing key**, so *Help → Check for updates* says "Not available yet" and the *Check for updates when
MarkFlow starts* preference is greyed out.

<details>
<summary><b>Show the steps to publish signed updates</b></summary>
<br>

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

### Building on macOS and Linux

The release workflow ([.github/workflows/release.yml](.github/workflows/release.yml)) builds all three
installers on every tag and starts the macOS and Linux builds as a smoke test. To build locally, follow Tauri's [prerequisites](https://tauri.app/start/prerequisites/)
for your system, then:

- **macOS:** `npx tauri build --target universal-apple-darwin --bundles dmg` (after
  `rustup target add aarch64-apple-darwin x86_64-apple-darwin`).
- **Linux:** `npx tauri build --bundles appimage`, with WebKitGTK 4.1 and the **OpenSSL** development headers
  (`libssl-dev` on Debian/Ubuntu, `openssl-devel` on Fedora): AI requests and the updater use the system TLS library
  (`native-tls`).

On Linux, spelling reads a **Hunspell dictionary** (`en_US.aff` and `en_US.dic`) from `/usr/share/hunspell` or
`/usr/share/myspell` (the `hunspell-en-us` package); without one, spelling suggestions are simply off. AI keys need a
Secret Service provider (GNOME Keyring or KWallet).

PDF export, the Jump List, Mica and the WebView2 memory tuning are Windows features; the other systems skip them.

## How it's built

### Tech stack

| Layer | Technology |
|---|---|
| App shell | [Tauri 2](https://tauri.app) with the system WebView2, so the installer stays small |
| Core | Rust: files, Markdown rendering ([comrak](https://github.com/kivikakk/comrak)), HTML cleaning, spelling, export, AI requests |
| Interface | [Svelte 5](https://svelte.dev) and TypeScript, with no UI kit or CSS framework |
| Editor | [CodeMirror 6](https://codemirror.net) |
| Diagrams and maths | [Mermaid](https://mermaid.js.org) and [KaTeX](https://katex.org), loaded on demand |
| Tests | Vitest, `cargo test`, and WebdriverIO end-to-end tests against the real app |

### Design documents

| Document | What it holds |
|---|---|
| [PRODUCT.md](PRODUCT.md) | The product brief |
| [DESIGN.md](DESIGN.md) | The visual system, "Night current" |
| [docs/MarkFlow_architecture.md](docs/MarkFlow_architecture.md) | The full architecture and its decisions |
| [docs/releases/](docs/releases/) | Each release's records: checkpoint, rulings and build storage |

## Feedback and contributing

### Report a bug or suggest an idea

[Open an issue](../../issues/new). *File → About → Copy diagnostics* copies your version details (never your file
names or text) so you can paste them in.

### Contribute code

Open an issue first to talk it through, then send a pull request. Please run `npm test` and `npm run check` before
you do.

## License

MarkFlow is free software, released under the **[GNU General Public License v3.0 or later](LICENSE)** (GPL-3.0-or-later).

### In plain words

You can use MarkFlow for anything, study its code, change it and share it, including your changed versions. If you
share a changed version, you must share its source code under the same licence and keep the copyright notice. You may
also use any later version of the GPL that the Free Software Foundation publishes. It comes with no warranty.

Copyright © 2026 Benedictus RH.

### Third-party software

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
<br>
<img src="icon/MarkFlow_icon_app.png" alt="" width="48" height="48"><br>
<sub>If MarkFlow helps you write, a ⭐ helps other people find it.</sub>
</div>

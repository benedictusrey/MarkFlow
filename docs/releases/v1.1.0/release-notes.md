# MarkFlow 1.1.0

Faster to open, steadier to read, redesigned File pages, and a new Linux app.

## Highlights

- **A calmer start:** the window appears once, finished, with your file in it.
- **Redesigned File pages,** from New to Close: templates and your document shown as small pages, one clear list style
  for actions and settings, and a proper print layout.
- **Smoother everywhere:** the preview redraws only what changed, scrolling drops far fewer frames, and the caret
  glides as you type.
- **Pick up where you left off:** your files, their order and pinned tabs come back. Ctrl+Shift+T reopens a closed file.
- **AutoSave:** a second after typing stops, or when you leave the document. Off until you turn it on.
- **Files in order:** move files by dragging or with cut and paste, duplicate, filter, sort by newest, and favourites.
- **Open Word documents:** a `.docx` becomes a new Markdown document. The Word file is not changed.
- **Your page:** page view, page width, text size, spacing, fonts and three sizes of controls.
- **Writing help:** Quick Parts, a word goal per document, and reading ease.

## New on Linux

MarkFlow for Linux now brings its own Chromium engine (through Electron) in place of the system's WebKitGTK, with the
same Rust core as before. Pages look the same on every distribution, **PDF export works**, and there are `.deb` and
`.rpm` packages next to the AppImage. The price is a larger download and more memory: about 190 MB with a note open.

## Install

| System | Download | Runs on |
|---|---|---|
| Windows | `MarkFlow_1.1.0_x64-setup.exe` | Windows 10 (1809 or later) and 11, 64-bit; ARM PCs through emulation |
| macOS | `MarkFlow_1.1.0_universal.dmg` | macOS 11 or later, Apple silicon and Intel |
| Ubuntu, Debian, Mint | `MarkFlow_1.1.0_amd64.deb` | Ubuntu 20.04, Debian 11 and newer, 64-bit |
| Fedora | `MarkFlow-1.1.0-1.x86_64.rpm` | Current releases, 64-bit |
| Other Linux | `MarkFlow_1.1.0_amd64.AppImage` | 64-bit distributions from 2020 on |

Install over 1.0.0; your settings and files are kept. The installers are not code-signed yet:

- **Windows:** if SmartScreen warns you, choose **More info**, then **Run anyway**.
- **macOS:** drag MarkFlow into Applications and open it once; when macOS refuses, go to **System Settings →
  Privacy & Security** and choose **Open Anyway**. If macOS says the app is damaged, run
  `xattr -dr com.apple.quarantine /Applications/MarkFlow.app` once.
- **Linux:** `sudo apt install ./MarkFlow_1.1.0_amd64.deb`, `sudo dnf install ./MarkFlow-1.1.0-1.x86_64.rpm`, or
  `chmod +x` the AppImage and run it (it needs `fuse3`, which most desktops have). On Ubuntu 24.04 and later, prefer
  the `.deb`: the AppImage runs there without Chromium's sandbox.

To check a download, compare its SHA-256 with `SHA256SUMS.txt` (`Get-FileHash <file>` on Windows,
`shasum -a 256 <file>` on macOS, `sha256sum <file>` on Linux).

## Changes to know about

- MarkFlow now opens the files from last time. *Preferences > General* can start it empty.
- `==text==` is shown as highlighted text in the preview.
- With AutoSave on, version history keeps one version for every five minutes of automatic saving.
- Opening a Word file leaves out pictures, text boxes, equations and comments.
- PDF export and spelling are not on macOS yet. The Jump List, Snap Layouts and Mica are Windows only.

## Also fixed

- `markflow notes.md` from a terminal keeps the file's folder, so its pictures show and it saves in place.
- On Linux, a local AI provider that needs no key can be saved without a keyring, and renaming never replaces a file.

## Licence

GPL-3.0-or-later. Made by [Benedictus RH](https://github.com/benedictusrey).

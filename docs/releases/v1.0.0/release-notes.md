# MarkFlow 1.0.0

The first release of MarkFlow: a calm, fast Markdown editor for Windows, macOS and Linux. Write with live styling and
a Word-style ribbon, then read the same file as a finished page. Your notes stay plain `.md` files.

## Highlights

- **Write and read:** live-styled Markdown, a Preview that renders tables, Mermaid diagrams and KaTeX maths, and a
  split view. Ctrl+E (⌘E on macOS) switches between them.
- **Familiar tools:** a ribbon with KeyTips (Alt), a command palette (Ctrl+Shift+P), Outline, Explorer and folder
  search.
- **Make it yours:** eight built-in themes, and a Theme Studio that builds your own with readable contrast and
  imports VS Code themes.
- **Quiet help:** system spelling (Windows and Linux), Markdown checks with one-click fixes, and completions that
  appear only after Markdown syntax.
- **Optional AI:** rewrite, summarise, translate or continue writing with Anthropic, OpenAI, Google Gemini,
  OpenRouter, Ollama, LM Studio or any compatible endpoint. Off until you set it up; keys stay in the system keychain.
- **Never lose work:** safe saving, crash recovery for unsaved documents, and local version history.
- **Export:** HTML, PDF (Windows) and Word.
- **Private by default:** no telemetry, no account, offline unless you turn something on.

## Install

| System | Download | Runs on |
|---|---|---|
| Windows | `MarkFlow_1.0.0_x64-setup.exe` | Windows 10 (1809 or later) and 11, 64-bit; ARM PCs through emulation |
| macOS | `MarkFlow_1.0.0_universal.dmg` | macOS 11 or later, Apple silicon and Intel |
| Linux | `MarkFlow_1.0.0_amd64.AppImage` | Most 64-bit distributions from 2022 on |

The installers are not code-signed yet:

- **Windows:** if SmartScreen warns you, choose **More info**, then **Run anyway**.
- **macOS:** drag MarkFlow into Applications and open it once; when macOS refuses, go to **System Settings →
  Privacy & Security** and choose **Open Anyway**. If macOS says the app is damaged, run
  `xattr -dr com.apple.quarantine /Applications/MarkFlow.app` once.
- **Linux:** `chmod +x MarkFlow_1.0.0_amd64.AppImage`, then run it. Ubuntu 22.04 and later need `libfuse2` once.

Check that your download is intact: compare its SHA-256 with `SHA256SUMS.txt` on this release
(`Get-FileHash <file> -Algorithm SHA256` on Windows, `shasum -a 256 <file>` on macOS, `sha256sum <file>` on Linux).

## Platform notes

- PDF export, the Jump List and the Mica window backdrop are Windows only.
- Spelling uses Windows' spell checker, or a Hunspell dictionary on Linux (`hunspell-en-us`). Spelling on macOS
  comes in a later release.
- AI keys are kept in Windows Credential Manager, the macOS Keychain, or the Linux Secret Service (GNOME Keyring or
  KWallet).

## Licence

GPL-3.0-or-later. Made by [Benedictus RH](https://github.com/benedictusrey).

# MarkFlow 1.0.0

The first release of MarkFlow: a calm, fast Markdown editor for Windows. Write with live styling and a Word-style
ribbon, then read the same file as a finished page. Your notes stay plain `.md` files.

## Highlights

- **Write and read:** live-styled Markdown, a Preview that renders tables, Mermaid diagrams and KaTeX maths, and a
  split view. Ctrl+E switches between them.
- **Familiar tools:** a ribbon with KeyTips (Alt), a command palette (Ctrl+Shift+P), Outline, Explorer and folder
  search.
- **Make it yours:** eight built-in themes, and a Theme Studio that builds your own with readable contrast and
  imports VS Code themes.
- **Quiet help:** Windows spelling, Markdown checks with one-click fixes, and completions that appear only after
  Markdown syntax.
- **Optional AI:** rewrite, summarise, translate or continue writing with Anthropic, OpenAI, Google Gemini,
  OpenRouter, Ollama, LM Studio or any compatible endpoint. Off until you set it up; keys stay in Windows
  Credential Manager.
- **Never lose work:** safe saving, crash recovery for unsaved documents, and local version history.
- **Export:** HTML, PDF and Word.
- **Private by default:** no telemetry, no account, offline unless you turn something on.

## Install

Download `MarkFlow_1.0.0_x64-setup.exe` below and run it. It installs for your user only and needs Windows 10
(1809 or later) or Windows 11, 64-bit.

The installer is not code-signed yet, so Windows SmartScreen may warn you: choose **More info**, then **Run anyway**.
Check that your download is intact first:

```powershell
Get-FileHash .\MarkFlow_1.0.0_x64-setup.exe -Algorithm SHA256
```

SHA-256: `994e7567d3b1c3d4893fb24982698b4002e4ce1b5a9b3c55497a29966dab1d9a`

## Licence

GPL-3.0-or-later. Made by [Benedictus RH](https://github.com/benedictusrey).

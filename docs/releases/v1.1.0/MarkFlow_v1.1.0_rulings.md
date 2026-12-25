# MarkFlow 1.1.0: decisions

What was decided while building 1.1.0, why, and what it costs if it was the wrong call.

| Decision | Why | Cost |
|---|---|---|
| The window is made visible but hidden by Windows (cloaked) until its page is ready | A webview started in a hidden window takes 270 ms longer | If the hook fails, the window shows while loading, as in 1.0.0 |
| The start waits half a second for last session's files, then goes on | One file on a share that is away held up the file the user asked for | Slow files join the tabs a moment later |
| Last session's files open by default | Office users expect it; *Preferences > General* turns it off | A start that differs from 1.0.0 |
| AutoSave is off by default; history keeps one version per five minutes of automatic saving | Otherwise automatic saves push out older versions | Steps between automatic saves are not in history |
| `==text==` is drawn as a highlight | The ribbon's Highlight button writes it | A document with literal `==` pairs shows a mark |
| Every preview block is measured once, while nobody scrolls | The scroll bar crept and the page jumped | About 1 ms more layout work per scroll step in long documents |
| The sidebar opens in one step, with its contents | Animating a width is ruled out by DESIGN.md | None seen |
| Ribbon rows are 22 px, not 16 | Easier to read and hit | About 21 px less room for text; Compact gives some back |
| Page width: Normal 68 characters, Narrow 56 | Keeps the look of 1.0.0 | None seen |
| Zoom changes the pane that is showing | It is the one being read | Editor and preview sizes can differ |
| Settings out of range are limited where they are used | A hand-edited file still loads | The file can hold a number that is not the one shown |
| Broken-link checks look at files and headings only | Checking the web would send addresses out | A dead web link is not found |
| Word goals belong to a document | A report and a note need different ones | No single goal for everything |
| Word files are read by MarkFlow's own small reader | The library in use stops the app on odd files | Pictures, text boxes, equations and comments are left out |
| Linux uses Electron over the same Rust core; Windows and macOS stay on Tauri | WebKitGTK differs per distribution, draws slower and can't make PDFs | About 95 to 130 MB to download and 190 MB of memory, and Electron must be kept up to date |
| The core talks to Electron by lines of JSON over its input and output | No open port, nothing for another program to reach | Large pictures cost an extra copy |
| If the core stops, MarkFlow says so and closes | Going on would pretend to save | The last few seconds of typing can be lost |
| The AppImage starts without Chromium's sandbox where the system forbids it | The other choice is an app that doesn't start on Ubuntu 24.04 | One layer less there; the page still has no Node, no scripts of its own and a strict policy. The `.deb` keeps the sandbox |
| Linux packages are built on Ubuntu 20.04 | They then run on anything newer | That system must be kept for building |
| Only macOS is built on GitHub Actions, started by hand | It needs a Mac; pushes and tags must not cost minutes | A release takes a few manual steps |

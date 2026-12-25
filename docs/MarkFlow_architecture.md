# MarkFlow Architecture and Implementation Plan

**Goal:** A desktop Markdown writer and reader that opens instantly, stays light on RAM, edits Markdown with live
styling, reads it as Markdown or a polished preview, and helps quietly while you write.

**Architecture:** A Tauri 2 shell. Rust owns files, parsing, rendering, linting, spelling, AI networking and
secrets. A Svelte 5 front-end owns the window chrome (title bar, ribbon, tabs, status bar), a CodeMirror 6 editor
and a preview pane. One command registry feeds the ribbon, the command palette, keyboard shortcuts and context
menus. Themes are token JSON applied as CSS custom properties.

**Tech stack:** Rust (stable), Tauri 2, Svelte 5 (runes) + TypeScript 5, Vite, CodeMirror 6 / Lezer, comrak,
ammonia, KaTeX and Mermaid (lazy), Vitest, `cargo test`, WebdriverIO + tauri-driver.

**Spec:** Part A of this document. It is the spec; Part B implements it.

---

## Part A: Architecture

### A1. Product context

| | |
|---|---|
| Who | Writers, students, developers and note-takers on Windows first, and on macOS and Linux, who want Word's discoverability with Markdown's plain files. |
| Job | Open a `.md` file, write or read it without friction, save it byte-faithfully. |
| Surface mode | **Operate** for the writer (precision, familiarity, density where needed). **Read** for the preview (measure, rhythm, typography). |
| Tone | Calm, precise, a little nocturnal: the icon's deep navy with ribbon colours used as signals, never as decoration. |
| Non-goals for v1 | Real-time collaboration, cloud sync, plugin marketplace, mobile, MDX execution. |
| Principles | 1. Plain files are sacred: never rewrite what the user did not change. 2. Fast before fancy: every feature has a latency and RAM budget. 3. Help without nagging. 4. Everything reachable by keyboard. 5. Offline by default; network only for AI and opt-in update checks. |

### A2. Platform decision and RAM strategy

You asked for the smallest RAM footprint while staying a full app. Three options were weighed:

| Option | Idle RAM (est., one small doc) | Cost |
|---|---|---|
| Native Rust UI (Slint, iced, GPUI) | 30 to 50 MB | We would have to build rich text layout, live Markdown styling, KaTeX, Mermaid, HTML/PDF export and IME support ourselves. Months of extra work, weaker compatibility. |
| Electron | 200 to 300 MB, ~100 MB installer | Bundles its own Chromium. Fails the footprint goal. |
| **Tauri 2 + system WebView2 (chosen)** | **≤ 120 MB budget** (measured, see below), ~6 to 8 MB installer | WebView2 is shared with Edge and already on Windows 11. Web tech gives us CodeMirror, KaTeX and Mermaid. |

**Since 1.1.0, Linux is the exception.** Its system web view (WebKitGTK) differs per distribution, so the Linux app
puts Electron's window around the same page and the same Rust core. The memory budgets below are for Windows; Linux
takes about 190 MB with a small document. macOS uses Tauri with the system's WebKit.

**How we keep WebView2 small (each item is measured in Task 24):**

1. **Heavy work in Rust, not JS.** Markdown parsing and HTML rendering (comrak), sanitising (ammonia), linting,
   style checks, spelling, HTML-to-Markdown (htmd), DOCX/HTML export and all AI HTTP run in Rust. The JS heap holds
   the UI, the editor state and the preview DOM only.
2. **Lazy modules.** KaTeX, Mermaid, the Theme Studio, the Assist panel and code-language grammars load only when a
   document or action needs them. A document without math never loads KaTeX.
3. **One highlighter.** Preview code blocks use the same Lezer parsers as the editor (`@lezer/highlight`), not
   Shiki or Prism, so there is no second grammar engine or WASM.
4. **Viewport-only work.** CodeMirror already renders only the visible viewport. Preview sections use
   `content-visibility: auto`, and a long document's preview (rendered HTML over 512 KB) keeps only the chunks near
   the viewport in the DOM; the rest are placeholders of their measured height (`reader/windowed.ts`, R139).
   Mermaid lays diagrams out with dagre, not ELK, unless a diagram asks for ELK. Spelling and style checks run only
   on visible, changed blocks.
5. **WebView2 tuning.** `MemoryUsageTargetLevel = Low` (`ICoreWebView2_19`) when the window is minimised or hidden,
   back to Normal on restore. Browser arguments disable unused Edge features (translate, SmartScreen prompts in
   the webview, background networking); the exact list is kept only if measurement shows a saving.
6. **Single window, tabs inside.** Extra documents are tabs, not windows, so there is one renderer process.
7. **No UI kit, no CSS framework, no state library.** Svelte compiles away; the CSS is hand-written tokens.

**Budgets (enforced by `scripts/measure-ram.ps1`, which sums the private working set of `markflow.exe` and its
`msedgewebview2.exe` children):**

| Scenario | Budget |
|---|---|
| Idle, one 50 KB document, Markdown view | ≤ 120 MB |
| 1 MB document in Preview with Mermaid and KaTeX loaded | ≤ 180 MB |
| Minimised for 30 s | ≤ 60 MB |
| Installer (NSIS, WebView2 download bootstrapper) | ≤ 8 MB |

### A3. System architecture

```
┌──────────────────────────── WebView2 (Svelte 5) ─────────────────────────────┐
│ Shell: TitleBar · Ribbon · Backstage · DocTabs · Sidebars · StatusBar        │
│ Command registry ──► ribbon buttons, palette, keymap, context menus          │
│ Editor (CodeMirror 6): live styling, completions, diagnostics, ghost text    │
│ Reader: Preview (patched HTML) · ModeSwitch · scroll sync                    │
│ Theme engine: tokens → CSS custom properties                                 │
└───────────────▲───────────────────────────────────────┬──────────────────────┘
                │ typed invoke() / Channel streams      │ events (file changed, AI chunks)
┌───────────────┴───────────── Rust core (Tauri 2) ─────▼──────────────────────┐
│ doc/      open, atomic save, encoding + EOL, watcher, hot-exit, history      │
│ render/   comrak → sanitize → HTML with sourcepos; export HTML/PDF/DOCX      │
│ suggest/  lint rules, style rules, spelling (OS spell checker)               │
│ ai/       provider trait: Anthropic, OpenAI-compatible; keychain; streaming  │
│ workspace/ folder index (files, headings), search                            │
│ platform/ WebView2 memory level, jump list, snap layouts                     │
│ settings  JSON in app config dir, schema-versioned                           │
└──────────────────────────────────────────────────────────────────────────────┘
```

**On Linux** the upper box is Electron and the lower one a child process, `markflow-core`: the same commands compiled
with the feature `headless` (Tauri's mock runtime, no web view). They exchange one JSON object per line over the
child's input and output (`src-tauri/src/headless.rs`, `electron/core.cjs`). `electron/preload.cjs` gives the page the
bridge it already uses, so the front end is the same on every system. The shell itself answers only window, clipboard
and drop calls from a fixed list; dialogs and PDF printing are asked for by the core.

**Data flow while typing:** keystroke → CodeMirror transaction (sync, < 8 ms) → live-styling decorations update
incrementally → after a 150 ms pause the doc text goes to Rust `render_markdown` (Preview or Split visible only)
→ HTML patched into the preview with idiomorph → after a 400 ms pause, changed blocks go to `suggest_check` →
diagnostics return and are shown under the suggestion policy (A7).

### A4. Repository layout

```
MarkFlow/
  MarkFlow_architecture.md        this document
  PRODUCT.md, DESIGN.md           design context extracted from A1 and A8 (Task 1)
  icon/MarkFlow_icon_app.png (drafts in icon/drafts/)
  package.json, vite.config.ts, svelte.config.js, tsconfig.json
  scripts/measure-ram.ps1, scripts/bench-typing.ts
  src/
    main.ts, App.svelte
    lib/commands/   registry.ts, keymap.ts, builtin/{file,edit,format,insert,view,review,assist,help}.ts
    lib/shell/      TitleBar.svelte, DocTabs.svelte, StatusBar.svelte, CommandPalette.svelte, QuickOpen.svelte
    lib/shell/ribbon/    Ribbon.svelte, RibbonTab.svelte, RibbonGroup.svelte, RibbonButton.svelte,
                         SplitButton.svelte, Dropdown.svelte, Gallery.svelte, TableGridPicker.svelte, KeyTips.svelte,
                         tabs/{home,insert,review,view,assist,help,table,code,image}.ts
    lib/shell/backstage/ Backstage.svelte, pages/{New,Open,Save,Export,Print,Properties,Preferences,About}.svelte
    lib/shell/sidebar/   Explorer.svelte, Outline.svelte, FolderSearch.svelte
    lib/editor/     createEditor.ts, liveStyle.ts, mdCommands.ts, tables.ts, paste.ts, scrollSync.ts,
                    completions/{links,headings,images,languages,emoji,frontmatter}.ts, ghostText.ts, diagnostics.ts
    lib/reader/     Preview.svelte, patch.ts, lazy/{katex,mermaid}.ts, codeHighlight.ts, ModeSwitch.svelte
    lib/suggest/    policy.ts, QuickFixMenu.svelte, AiResultCard.svelte
    lib/theme/      schema.ts, factory.ts, contrast.ts, apply.ts, vscodeImport.ts, builtin/*.json, ThemeStudio.svelte
    lib/state/      documents.svelte.ts, settings.svelte.ts, ui.svelte.ts
    lib/ipc/        api.ts, events.ts
    lib/i18n/       en.json, t.ts
    styles/         reset.css, tokens.css, base.css, motion.css, prose.css, print.css
  src-tauri/
    Cargo.toml, tauri.conf.json, capabilities/default.json, icons/
    src/lib.rs, src/main.rs, src/commands.rs, src/settings.rs, src/error.rs
    src/doc/        io.rs, encoding.rs, watch.rs, recovery.rs, history.rs, recent.rs
    src/render/     markdown.rs, sanitize.rs, export_html.rs, export_pdf.rs, export_docx.rs, html_to_md.rs
    src/suggest/    mod.rs, lint.rs, style.rs, spell/{mod.rs,windows.rs,macos.rs,hunspell.rs}
    src/ai/         mod.rs, provider.rs, anthropic.rs, openai_compat.rs, presets.json, keystore.rs, prompts.rs
    src/workspace/  index.rs, search.rs
    src/platform/   webview_mem.rs, jumplist.rs
    src/host.rs, src/headless.rs, src/bin/markflow-core.rs   the core without a window (Linux)
  electron/         main.cjs, preload.cjs, core.cjs, shell.cjs, test/   the Linux window and packages
  tests/e2e/        wdio.conf.ts, specs/*.e2e.ts, fixtures/*.md
```

### A5. Window layout

```
┌────────────────────────────────────────────────────────────────────────────────┐
│ ◆ [Save][Undo][Redo]   Notes.md  MarkFlow     [ Search commands    Alt+Q ]  – ▢ × │ 36 px title bar
├────────────────────────────────────────────────────────────────────────────────┤
│ File  Home  Insert  Review  View  Assist  Help        Table (contextual)    ˄    │ 32 px tab strip
│ ┌Clipboard──┐┌Text──────────────┐┌Paragraph────────┐┌Styles────────┐┌Editing┐  │ 64 px classic
│ └───────────┘└──────────────────┘└─────────────────┘└──────────────┘└───────┘  │ (32 px simplified)
├────────┬───────────────────────────────────────────────────────────────────────┤
│ Side   │ Notes.md ●   Draft.md   +                  [ Markdown | Preview ] [⫼]  │ 34 px doc bar
│ bar    │                                                                       │
│ 240 px │            editor or preview, centred, 72ch readable measure          │
│        │                                                                       │
├────────┴───────────────────────────────────────────────────────────────────────┤
│ Ln 12, Col 4   1,204 words   UTF-8   LF   GFM   2 suggestions   Saved          │ 24 px status bar
└────────────────────────────────────────────────────────────────────────────────┘
```

- **Title bar:** custom-drawn (`decorations: false`) with Windows 11 Snap Layouts on the maximise button
  (tauri-plugin-decorum; verify at implementation), Quick Access Toolbar (customisable: Save, Undo, Redo by
  default), document name with an "Edited" state, and the command search box (Alt+Q, as in Word; Ctrl+Shift+P
  also works). Mica backdrop on Windows 11
  behind title bar and ribbon (setting; solid fallback).
- **Ribbon modes:** Classic (icons with labels, group names below), Simplified (one row), Auto-hide (tabs only,
  ribbon drops down on click). Ctrl+F1 toggles collapse. The chevron at the far right switches modes.
- **Adaptive ribbon:** as width shrinks, groups collapse in a fixed priority order: labels drop first, then
  low-priority groups fold into a single group button with a flyout, mirroring Word's scaling.
- **KeyTips:** pressing Alt shows letter badges over tabs (F, H, N, R, W, A, Y), then over commands, exactly like
  Word. Esc steps back a level.
- **Doc bar:** document tabs (dirty dot on unsaved tabs, middle-click closes, drag to reorder) and, on the right,
  the **Markdown | Preview** switch plus the split-view toggle.
- **Status bar:** each item is a button: line/column opens Go to line, word count opens document stats, encoding
  and line-ending reopen/convert, flavour opens Markdown compatibility, suggestion count opens the Review pane,
  save state shows Saved / Edited / Saving / Save failed.

### A6. Ribbon specification (Word, adapted for Markdown)

Every entry is a command id in the registry (A9). Shortcuts shown are defaults.

**File (Backstage, full-window view sliding over the document; Esc returns)**

| Page | Contents |
|---|---|
| New | Blank document (Ctrl+N), templates: Note, Meeting notes, README, Blog post, Changelog, Journal entry, Slide outline. User templates folder. |
| Open | Open file (Ctrl+O), Open folder, Recent files (pinned on top, 20 kept, filter box), recent folders. |
| Save | Save (Ctrl+S), Save as (Ctrl+Shift+S), Save all, Save a copy, Revert to saved. |
| Export | HTML (standalone, current theme or clean), PDF, Word (.docx), plain text, copy as rich text. |
| Print | Print preview using print stylesheet, page size, margins, header/footer toggle, print (Ctrl+P is quick open; print is Ctrl+Alt+P). |
| Properties | Path, size, created/modified, encoding, line endings, word/char/reading-time stats, front matter editor (key/value form that writes YAML). |
| History | Local snapshots taken on each save; diff against current; restore. |
| Preferences | Ctrl+, (see Task 14 for sections). |
| About | See A12. |
| Close | Close document (Ctrl+W), Close all, Exit (Alt+F4). |

**Home**

| Group | Commands |
|---|---|
| Clipboard | Paste (Ctrl+V; HTML on clipboard converts to Markdown), Paste as plain text (Ctrl+Shift+V), Cut, Copy, Copy as rich text, Copy as HTML |
| Text | Bold (Ctrl+B), Italic (Ctrl+I), Strikethrough (Ctrl+Shift+X), Inline code (Ctrl+\`), Highlight `==` (Ctrl+Shift+H, flagged non-portable), Superscript, Subscript, Clear formatting (Ctrl+Space) |
| Paragraph | Style dropdown (Paragraph, Heading 1 to 6; Ctrl+0 to Ctrl+6), Bulleted list (Ctrl+Shift+8), Numbered list (Ctrl+Shift+7), Task list (Ctrl+Shift+9), Decrease/Increase indent (Shift+Tab / Tab in lists), Blockquote (Ctrl+Shift+.), Callout (Note, Tip, Important, Warning, Caution) |
| Styles | Gallery of heading levels rendered in the current theme; click applies, hover previews in place |
| Editing | Find (Ctrl+F), Replace (Ctrl+H), Go to line (Ctrl+G), Select all, Select next occurrence (Ctrl+D) |

**Insert**

| Group | Commands |
|---|---|
| Links | Link (Ctrl+K, as in Word), Link to heading, Footnote (Ctrl+Alt+F), Bookmark anchor |
| Media | Image from file (copied into `assets/` beside the document), Image from URL, Paste image |
| Tables | Table (grid picker up to 8×10, plus "Table from CSV/clipboard") |
| Blocks | Code block (language picker), Math inline / block, Mermaid diagram (starter templates: flowchart, sequence, gantt, class), Horizontal rule, Details/summary, HTML comment |
| Document | Front matter, Table of contents (marker block, kept updated on save), Date and time, Special character, Emoji |

**Review**

| Group | Commands |
|---|---|
| Proofing | Spelling on/off, language, Add to dictionary, Suggestions pane (Ctrl+Shift+R) |
| Suggestions | Intensity: Off / Quiet / Helpful, Next / Previous suggestion (F8 / Shift+F8), Fix all Markdown issues |
| Insights | Word count and reading time, Readability, Heading outline check, Link checker (relative files and anchors; web links on demand) |
| Compare | Compare with saved, Compare with snapshot |

**View**

| Group | Commands |
|---|---|
| Mode | Markdown / Preview (Ctrl+E toggles), Split (Ctrl+\\), Lock editing (read-only) |
| Focus | Focus mode (dims all but the current paragraph), Typewriter scrolling, Full screen (F11), Zen (hides chrome; Esc exits) |
| Show | Sidebar (Ctrl+B is bold, so Ctrl+Shift+E Explorer, Ctrl+Shift+O Outline), Line numbers, Show syntax marks always, Word wrap, Readable line width |
| Zoom | Zoom in/out/reset (Ctrl+= / Ctrl+- / Ctrl+Alt+0; Ctrl+0 is Paragraph style), editor font size |
| Appearance | Theme picker gallery, Follow system light/dark, Open Theme Studio |

**Assist** (AI; shows a short setup card until a provider is configured)

| Group | Commands |
|---|---|
| Rewrite | Improve, Shorten, Expand, Fix grammar, Change tone (Formal, Friendly, Concise, Confident) |
| Generate | Continue writing, Summarise selection or document, Outline from notes, Title ideas |
| Translate | Translate selection (target language list) |
| Ask | Ask about this document (side panel, answers cite headings) |
| Provider | Active profile dropdown, Manage providers, Privacy: what gets sent |

**Help:** Markdown guide (interactive cheat sheet that inserts examples), Keyboard shortcuts (searchable, printable),
What's new, Check for updates, Report an issue (opens browser with diagnostics copied, nothing sent automatically),
About MarkFlow.

**Contextual tabs (appear when the cursor is inside the element, accent-tinted label):**
Table (insert row above/below, column left/right, delete, align left/centre/right, format table, sort by column,
convert to CSV); Code (language, copy, wrap, format JSON); Image (edit alt text, resize via HTML width, open
file, reveal in Explorer); Link (open, edit, unlink, check).

### A7. Smart suggestions

**Goal:** helpful the way a good editor sitting beside you is helpful: speaks rarely, never interrupts, easy to
silence.

**Four kinds, each with its own surface:**

| Kind | Examples | Surface | Trigger |
|---|---|---|---|
| Completions | `[` + text → headings and files; `](` → paths; `![` → images in `assets/`; ` ``` ` → languages; `:sm` → emoji; front matter keys | Small popover under the caret, max 7 rows | Only after a syntax trigger character. Never on plain prose. |
| Markdown hygiene | Heading level jump, duplicate heading, missing image alt, broken relative link or anchor, unclosed fence, bare URL, mixed list markers, trailing spaces, syntax not supported on GitHub | Faint dotted underline plus a gutter mark | Block-level, after a 400 ms pause, and never on the line being edited until the caret leaves it |
| Spelling and style | Misspelling (OS dictionary), repeated word, very long sentence (> 35 words), filler words, passive voice (Helpful mode only, English only) | Coral wavy underline for spelling; teal dotted underline for style | Same pause rules; checked words in code, URLs, front matter and math are skipped |
| AI | Ghost-text continuation; rewrite results | Grey ghost text after the caret; a result card below the selection | Ghost text only in Helpful mode with AI enabled, after a 1.2 s pause at the end of a paragraph, at most once per paragraph. Rewrite only on request. |

**Policy rules (owned by `lib/suggest/policy.ts`, unit-tested):**

1. One floating suggestion surface at a time. A completion popover suppresses everything else.
2. Nothing appears during IME composition, during selection drag, or within 400 ms of the last keystroke.
3. Underlines never appear on the word being typed; a word is checked once the caret has left it.
4. Tab accepts only when a ghost suggestion or popover is visible; otherwise Tab is indent. Esc dismisses.
   Ctrl+→ accepts ghost text word by word.
5. Quick fixes never auto-open: a small lightbulb appears in the gutter when the caret is on a flagged range;
   Ctrl+. or a click opens the fix menu (fix, fix all of this kind, ignore once, ignore rule in this document,
   turn off this kind).
6. Ignores are remembered: per document in a sidecar cache in app data (never written into the `.md` file), and
   globally per rule.
7. Rate limit: at most 3 new underlines appear per 10 s of active typing; the rest queue until a pause, so the
   page does not light up all at once.
8. Intensity levels: **Off**; **Quiet (default):** completions, spelling, Markdown hygiene; **Helpful:** adds style
   hints and AI ghost text (if AI configured).
9. All suggestions are listed in the Review pane (F8 to walk them), so nothing is only reachable by hovering.

### A8. AI providers

**Shape:** a Rust `Provider` trait with two wire formats that cover nearly every service:

```rust
pub trait Provider: Send + Sync {
    async fn stream(&self, req: AiRequest, tx: Channel<AiChunk>, cancel: CancellationToken) -> Result<AiUsage, AiError>;
    async fn list_models(&self) -> Result<Vec<ModelInfo>, AiError>;
    async fn test(&self) -> Result<TestReport, AiError>;
}
pub enum WireFormat { AnthropicMessages, OpenAiChat }
```

**Presets** (`src-tauri/src/ai/presets.json`, data only; every base URL is re-verified at implementation):

| Preset | Wire format | Base URL | Auth |
|---|---|---|---|
| Anthropic (Claude) | AnthropicMessages | `https://api.anthropic.com/v1` | `x-api-key` + `anthropic-version` header |
| OpenAI (ChatGPT models) | OpenAiChat | `https://api.openai.com/v1` | Bearer |
| Google Gemini | OpenAiChat | `https://generativelanguage.googleapis.com/v1beta/openai` | Bearer (Gemini API key) |
| OpenRouter | OpenAiChat | `https://openrouter.ai/api/v1` | Bearer |
| OpenCode (Zen/Go gateway) | OpenAiChat | user-confirmed URL; shipped as a preset only if verified OpenAI-compatible | Bearer |
| Ollama (local) | OpenAiChat | `http://localhost:11434/v1` | none |
| LM Studio (local) | OpenAiChat | `http://localhost:1234/v1` | none |
| Custom | either | user-entered | Bearer, custom header name, or none; extra headers JSON; extra body JSON |

Note: Antigravity is Google's coding IDE, not an API endpoint. Its models are reached through the Gemini preset.
ChatGPT subscriptions do not include API access; the OpenAI preset needs an API key.

**Anthropic specifics** (no official Rust SDK, so raw HTTPS via `reqwest` is the correct route): `POST
/v1/messages` with `stream: true`; default model `claude-opus-5-5` (user can pick any model from `GET /v1/models`,
for example `claude-haiku-5-5` for faster ghost text); `output_config: {effort: "low"}` for ghost text and
`"medium"` for rewrites; no `temperature`/`top_p`/`top_k` and no assistant prefill (both rejected by current
models); check `stop_reason` and show a calm message on `"refusal"`; send `fallbacks: "default"` with beta header
`server-side-fallback-2026-07-01` for Opus 5.5 and Sonnet 5.5 (the user is told this in the provider settings and
can turn it off); `anthropic-version` pinned to the version current at implementation.

**Profiles:** users save several profiles and assign one to *Quick* (ghost text, completions) and one to *Quality*
(rewrite, summarise, ask). A "Test connection" button reports latency, model list and a 1-token reply.

**Security and privacy:**
- Keys live in the OS keychain (`keyring`: Windows Credential Manager, macOS Keychain, Secret Service). The webview
  never receives a key; all requests leave from Rust. Settings JSON stores only a key reference.
- Ghost text sends at most the current paragraph plus 1,500 preceding characters; rewrite sends the selection plus
  its heading path. The first AI action per provider shows exactly what will be sent.
- Per-document "Never send to AI" toggle (stored in the sidecar cache, not the file).
- Every AI change arrives as a card (diff view: Accept, Retry, Discard). Accept is one undo step. Nothing is
  applied without a click or Tab.
- Errors (401, 429 with retry-after, timeouts at 30 s, malformed stream chunks, network loss) show in the card;
  the document is never touched by a failed request. Switching documents cancels in-flight requests.

### A9. Command registry, shortcuts, palette

```ts
// src/lib/commands/registry.ts
export interface Command {
  id: string;                     // 'format.bold'
  title: string;                  // i18n key resolved at render
  icon?: IconName;
  keys?: string[];                // ['Mod-b']
  when?: (ctx: CommandContext) => boolean;     // visibility
  enabled?: (ctx: CommandContext) => boolean;
  checked?: (ctx: CommandContext) => boolean;  // toggle state for ribbon
  run: (ctx: CommandContext, arg?: unknown) => void | Promise<void>;
}
export function register(cmd: Command): () => void;
export function execute(id: string, arg?: unknown): Promise<void>;
export function all(): Command[];
```

Ribbon definitions (`ribbon/tabs/*.ts`) reference command ids only, so a command's state (enabled, checked) is
identical everywhere. The palette (Ctrl+Shift+P or Alt+Q, also the title bar search) fuzzy-matches titles and shows
shortcuts. Quick open (Ctrl+P) searches recent files and the open folder. Users can rebind keys in Preferences;
conflicts are shown inline.

### A10. File handling

| Concern | Decision |
|---|---|
| Encoding | Detect BOM, then `chardetng`; decode with `encoding_rs`. Remember encoding, BOM and line endings per document; save with the same unless the user changes them in the status bar. |
| Atomic save | Write to a temp file in the same folder, flush, `persist` over the target (MoveFileEx replace on Windows). Original file is untouched if anything fails. File permissions preserved. |
| Failure | Read-only, locked, disk full, path gone: the document stays dirty, the status bar shows "Save failed", a bar explains why and offers Save as. |
| Untitled | Kept in hot-exit storage until saved; title from the first heading. |
| Hot exit | Every 5 s of idle, dirty buffers are snapshotted to app data. On launch after a crash or Windows shutdown, MarkFlow restores them with a "Recovered" bar. |
| External change | `notify` watcher. Clean document: reload silently, keep scroll, small status message. Dirty document: bar with Keep mine / Load from disk / Compare. |
| Close and quit | Dirty prompt: Save, Don't save, Cancel (Save is default; Esc cancels). Quit with several dirty documents shows one list dialog. |
| Recent | 20 files and 10 folders, pinnable; Windows Jump List mirrors them. |
| Open from OS | File associations for `.md`, `.markdown`, `.mdown`, `.mkd`, `.txt` (optional) via installer; single-instance plugin routes files to the running window as new tabs; drag and drop onto the window. |
| Images | Pasted/dropped images saved to `<doc folder>/assets/<doc-name>-<yyyyMMdd-HHmmss>.png` (pattern configurable); untitled documents ask to save first. |
| Large files | Above 5 MB: live styling limited to the viewport, preview on demand, suggestions off; a bar explains. |
| History | Snapshot on each save, kept 30 days or 50 per file, diffed with `similar`. |

### A11. Markdown compatibility

- CommonMark 0.31 + GitHub Flavored Markdown: tables, task lists, strikethrough, autolinks, footnotes.
- GitHub alerts (`> [!NOTE]`), YAML and TOML front matter (shown as a collapsible properties card in Preview),
  math `$…$` / `$$…$$` (KaTeX), Mermaid fences, emoji shortcodes, heading anchors with GitHub-style slugs, wiki
  links `[[…]]` (opt-in).
- Non-portable extensions (`==highlight==`, `^sup^`, `~sub~`, wiki links) are off by default and, when on, flagged
  by a hygiene hint: "Not supported on GitHub".
- Raw HTML allowed and sanitised by ammonia (no scripts, no event handlers, no `javascript:` URLs).
- Links open in the default browser after scheme check; relative `.md` links open as tabs.
- Remote images load by default (setting to block them).
- Compatibility suite: the CommonMark and GFM spec examples run in `cargo test` against comrak options.

### A12. About, updates, diagnostics

About (Help tab and File backstage): the app icon, "MarkFlow", version and build hash, release channel, WebView2
runtime version, OS version, Copy diagnostics, Third-party licences (generated at build by
`scripts/licences.mjs`: `cargo-about` for the Rust crates, installed into `.tools/cargo`, not a dependency; the npm
production packages are read straight from `package-lock.json` and `node_modules`, so no `license-checker`
devDependency is needed), links to website and source. Update checks are off until the user opts in on first
run; updates are signed (tauri-plugin-updater). No telemetry.

### A13. Design system ("Night current")

**Visual world.** Taken from the icon: deep navy ink and paper surfaces, with the ribbon colours (blue, teal,
coral, violet) used one at a time as functional signals. The multi-colour ribbon gradient appears only in the app
icon and the About page mark, never in UI chrome. Chrome is quiet and familiar (Windows 11 proportions, 4/8 px
radii); the writing surface is where care shows.

**Design rules:**
every colour and font through tokens; no `transition: all`; animate only `transform` and `opacity`;
`:focus-visible` on every control, appearing instantly; reduced-motion fallbacks; no tracked-caps or small-caps
labels (group labels are sentence case, one step smaller, muted); no card inside a card; no emoji as icons; no
decorative status dots (the unsaved dot is functional); no modal where an inline bar works.
Marketing-site rules apply only to a future MarkFlow website, not the app.

**Typography**

| Role | Face | Size / line height |
|---|---|---|
| UI | Segoe UI Variable (system-ui fallback; zero bytes shipped) | 13 px base, scale 11 / 12 / 13 / 14.5 / 16, ratio ~1.125 |
| Writing (editor) | iA Writer Quattro (SIL OFL, bundled woff2 subset) | 16 px default, 1.65 line height, 72ch measure |
| Code and syntax marks | JetBrains Mono (SIL OFL, bundled, regular + bold) | 0.9em of context |
| Preview body | user choice: Sans (system) or Serif (Source Serif 4, OFL, bundled variable) | 17 px, 1.7, 68ch |

Live-styled heading sizes in the editor: H1 1.75em, H2 1.45em, H3 1.25em, H4 1.1em, H5 and H6 1em; weight 650.
Fonts total under 700 KB.

**Spacing and shape:** 4 px base: 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48. Radius 4 (controls), 6 (menus,
popovers), 8 (dialogs, backstage panels). Popover shadow: `0 8px 24px rgb(0 0 0 / .28)` plus a 1 px border token.

**Colour tokens (default themes; full schema in Task 21).** Values below are the seeds; the factory derives the
rest and enforces contrast.

| Token | Dusk (dark, default) | Dawn (light) |
|---|---|---|
| `bg.editor` | `#121826` | `#FFFFFF` |
| `bg.chrome` (title bar, ribbon, status) | `#0E1320` | `#F3F5F9` |
| `bg.panel` (sidebar) | `#161D2D` | `#F7F8FB` |
| `bg.elevated` (menus, popovers) | `#1C2436` | `#FFFFFF` |
| `border.subtle` | `#263048` | `#E2E6EE` |
| `text.primary` | `#E6EAF2` | `#1A2133` |
| `text.muted` | `#9AA4B8` | `#5B6578` |
| `accent` (primary action, selection, focus ring, links) | `#6D8BFF` | `#3A5BD9` |
| `signal.teal` (style hints, success) | `#4FC8B8` | `#0F8577` |
| `signal.coral` (spelling, unsaved, destructive) | `#F08A7E` | `#C04A3A` |
| `signal.amber` (warnings) | `#E8B45C` | `#9A6400` |
| `brand.violet` (icon mark, About only) | `#9B6BDE` | `#7A4FC4` |

Built-in themes (8): **Dusk** and **Dawn** (defaults, follow system), **Linen** (warm paper, sepia ink, for long
reading), **Graphite** (neutral grey dark), **Tidewater** (deep teal dark), **Fjord** (cool blue-grey light),
**High contrast dark**, **High contrast light**. Windows forced-colours mode is respected.

**Motion** (snappy: users are in flow)

| Token | Duration | Use |
|---|---|---|
| `motion.instant` | 0 ms | Anything triggered by a keyboard shortcut (mode switch by Ctrl+E included) |
| `motion.fast` | 90 ms | Hover and press colour, ribbon button feedback |
| `motion.base` | 140 ms | Menus, popovers, tooltips (after a 500 ms hover delay), segmented-control indicator, ribbon tab underline |
| `motion.slow` | 200 ms | Backstage slide-in, sidebar open, dialog enter |

Easing: enter `cubic-bezier(0.2, 0, 0, 1)`; exit runs at 75 % of the enter duration with
`cubic-bezier(0.3, 0, 1, 1)`. Menus scale from 0.98 at their anchor with opacity. All motion uses CSS transitions
(interruptible: re-triggering reverses from the current value), only `transform` and `opacity`. Under
`prefers-reduced-motion: reduce` every duration becomes 0 except opacity fades capped at 80 ms. No load
choreography: the app opens straight into the document.

**The Markdown | Preview switch (signature control).** A two-segment control, 28 px tall, 4 px radius track in
`bg.panel` with a 1 px `border.subtle`; the selected segment is a raised pill in `bg.elevated` with a subtle
shadow, sliding between segments with `transform: translateX` at `motion.base` (0 ms when switched by keyboard).
Each segment has an icon (code brackets / open book) and a label; labels hide below 900 px window width, icons
stay, tooltips carry the shortcut. Arrow keys move between segments (ARIA `radiogroup`). Switching keeps the
reading position: the block at the top of the viewport (mapped through comrak `data-sourcepos`) stays at the top
in the other view. A split toggle sits beside it.

**Component states.** Every control has default, hover, active (pressed), focus-visible, disabled, checked (for
toggles) and, where it applies, loading and error. Ribbon toggles show checked with an accent-tinted background
and a 2 px accent underline.

**Copy voice.** Sentence case everywhere; buttons are verbs ("Save", "Save as…", "Load from disk"); errors say what
happened and what to do ("Couldn't save Notes.md: the file is read-only. Save a copy somewhere else?"); no
exclamation marks, no jokes in errors.

### A14. Accessibility and internationalisation

Full keyboard operation including KeyTips; ribbon uses ARIA `tablist`/`toolbar`; focus is never trapped except in
dialogs; contrast AA (4.5:1 text, 3:1 UI) enforced by the theme factory; screen-reader labels on every icon
button; CodeMirror's accessible editing kept intact; IME composition untouched by suggestions. Strings in
`i18n/en.json`; CSS uses logical properties so RTL locales can follow.

### A15. Performance budgets

| Metric | Budget (mid-range laptop, 100 KB document) |
|---|---|
| Cold start to editable | ≤ 600 ms |
| Keystroke to paint | ≤ 8 ms p95 |
| Preview refresh after typing pause | ≤ 150 ms after the pause |
| Markdown ↔ Preview switch | ≤ 50 ms |
| Open 5 MB file | ≤ 1 s to first paint |
| Theme switch | ≤ 30 ms, no re-instantiation of the editor |

---

## Part B: Implementation plan

## Global constraints

- Tauri 2.x, Svelte 5 (runes), TypeScript strict, Rust stable; Windows 10 1809+ and Windows 11 first.
- RAM and performance budgets in A2 and A15 are acceptance criteria, measured by `scripts/measure-ram.ps1` and
  `scripts/bench-typing.ts`.
- Front-end dependencies limited to: svelte, @codemirror/*, @lezer/*, idiomorph, katex (lazy), mermaid (lazy),
  lucide icons (tree-shaken SVG), @tauri-apps/api and plugin bindings. Anything else needs a line in this document.
- No literal colours or font families outside `styles/tokens.css` and theme JSON.
- Only `transform` and `opacity` are animated; durations from the motion tokens only.
- API keys never cross into the webview. No telemetry. Network only for AI and opted-in update checks.
- A file the user opened and did not edit must save byte-identical.
- All user-facing strings go through `t()`.

## Review focus

1. **Saving fails mid-way** (file locked by another app, read-only, disk full, folder deleted): the original file
   is intact, the buffer stays dirty, the user is offered Save as. Test in Task 4.
2. **Odd files round-trip:** UTF-16 LE with BOM, Windows-1252, CRLF, mixed line endings, no trailing newline,
   a 1 MB single line. Unedited save is byte-identical; edits keep the detected encoding and EOL. Test in Task 4.
3. **IME composition and fast typing** (Japanese/Chinese input, held keys): no popover, underline or ghost text
   during composition; no dropped characters. Test in Task 16.
4. **AI endpoint misbehaves** (401, 429, 30 s stall, non-SSE body, broken JSON chunk, user switches tab
   mid-stream): card shows the error, document untouched, request cancelled. Test in Task 19.
5. **Windows shutdown or crash with unsaved untitled documents:** content restored on next launch. Test in Task 6.

## Task cycle (applies to every task)

- [ ] **Step 1:** write the tests listed under the task.
- [ ] **Step 2:** run them; they fail for the stated reason.
- [ ] **Step 3:** implement the listed interfaces in the listed files.
- [ ] **Step 4:** run the task's verify command; all pass.
- [ ] **Step 5:** commit with the task's message (Conventional Commits).

Verify commands: Rust `cargo test --manifest-path src-tauri/Cargo.toml <filter>`; front-end
`npx vitest run <path>`; end-to-end `npm run e2e -- --spec tests/e2e/specs/<name>.e2e.ts`.

---

### Milestone 0: foundation

#### Task 1: scaffold, design context, RAM harness

**Files:** create the layout in A4 (empty modules), `PRODUCT.md` (from A1), `DESIGN.md` (from A13),
`scripts/measure-ram.ps1`, `src-tauri/tauri.conf.json`, `src/styles/{reset,tokens,base,motion}.css`.
**Produces:** `npm run tauri dev`, `npm run build`, `npm test`, `npm run e2e`, `npm run ram`.
- `git init`; Vite + Svelte 5 + TS strict; Tauri 2 with `decorations: false`, single window 1200×800, min
  720×480, icons generated from `icon/MarkFlow_icon_app.png` (`npx tauri icon`).
- `measure-ram.ps1 -Exe <path> -Seconds 10` prints total private working set (MB) of the process tree; exits 1
  above `-BudgetMb`.
- **Tests:** `tests/e2e/specs/boot.e2e.ts`: window opens, title is "Untitled — MarkFlow", editor focused.
  `npm run ram -- -BudgetMb 120` passes on the empty shell (baseline recorded in `DESIGN.md`).
- **Commit:** `chore: scaffold Tauri 2 + Svelte 5 app with RAM harness`

#### Task 2: command registry and keymap

**Files:** `src/lib/commands/registry.ts`, `keymap.ts`, tests `registry.test.ts`, `keymap.test.ts`.
**Produces:** `register`, `execute`, `all` (A9); `bindKeys(target: HTMLElement): () => void`;
`formatKeys(keys: string[], platform: 'win'|'mac'): string` ("Ctrl+B" / "⌘B").
- **Tests:** registering a duplicate id throws; `execute` of a disabled command is a no-op returning `false`;
  `Mod-b` maps to Ctrl on Windows; user override replaces default and conflict detection returns both ids.
- **Commit:** `feat: add command registry and keymap`

#### Task 3: settings

**Files:** `src-tauri/src/settings.rs`, `src/lib/state/settings.svelte.ts`, tests in both.
**Produces:** Rust `Settings` (serde, `version: u32`, defaults), commands `settings_get() -> Settings`,
`settings_set(patch: serde_json::Value) -> Settings`; TS `settings` rune store with `update(patch)`.
- Stored at `%APPDATA%/MarkFlow/settings.json`; unknown keys preserved; writes atomic (reuse Task 4 writer once it
  exists; temp-file write here until then).
- **Tests:** missing file yields defaults; corrupt JSON is backed up to `settings.bad.json` and defaults load;
  version 0 migrates to 1; patch merges deeply.
- **Commit:** `feat: add persisted settings`

### Milestone 1: documents and files

#### Task 4: document IO in Rust

**Files:** `src-tauri/src/doc/{io,encoding}.rs`, fixtures `src-tauri/tests/fixtures/*`.
**Produces:**
```rust
pub struct LoadedDoc { pub path: PathBuf, pub text: String, pub encoding: Enc, pub bom: bool, pub eol: Eol, pub mtime: SystemTime }
#[tauri::command] fn doc_open(path: PathBuf) -> Result<LoadedDoc, DocError>;
#[tauri::command] fn doc_save(path: PathBuf, text: String, encoding: Enc, bom: bool, eol: Eol) -> Result<SaveInfo, DocError>;
pub enum DocError { NotFound, PermissionDenied, ReadOnly, Locked, DiskFull, InvalidEncoding, Io(String) }
```
- Text is normalised to `\n` in memory; `eol` restores on save. Mixed EOL keeps the majority and reports it.
- **Tests:** round-trip byte-identical for each fixture (UTF-8, UTF-8 BOM, UTF-16 LE/BE BOM, Windows-1252, CRLF,
  mixed, no final newline, 1 MB single line); save to read-only file returns `ReadOnly` and leaves content
  unchanged; save when the target is open with an exclusive lock returns `Locked`; temp file is cleaned up after
  failure.
- **Commit:** `feat: add encoding-aware atomic document IO`

#### Task 5: documents, tabs, open/save flows

**Files:** `src/lib/state/documents.svelte.ts`, `src/lib/shell/DocTabs.svelte`, `src/lib/commands/builtin/file.ts`,
`src-tauri/src/doc/recent.rs`; plugins dialog, single-instance, window-state.
**Produces:** `documents` store: `open(path?)`, `newUntitled()`, `save(id)`, `saveAs(id)`, `saveAll()`,
`close(id)`, `closeAll()`, `active`, `isDirty(id)`; commands `file.new|open|openFolder|save|saveAs|saveAll|saveCopy|revert|close|closeAll|exit`.
- Dirty prompt with Save / Don't save / Cancel; quit with several dirty docs shows one list dialog.
- Single-instance forwards argv paths to `open`; drag and drop opens files; recent list updated on open/save.
- **Tests:** vitest: dirty flag clears on save and returns on edit; closing dirty doc calls prompt; Save on
  untitled routes to Save as. e2e `files.e2e.ts`: open fixture, edit, Ctrl+S, file on disk updated; Ctrl+Shift+S
  writes a new path and retitles the tab; closing with changes shows the prompt.
- **Commit:** `feat: add document tabs and open/save flows`

#### Task 6: watcher, hot exit, history

**Files:** `src-tauri/src/doc/{watch,recovery,history}.rs`, conflict bar component in `src/lib/shell/`.
**Produces:** event `doc://changed {path}`; `recovery_snapshot(docs)`, `recovery_list() -> Vec<Recovered>`;
`history_list(path)`, `history_read(id)`, snapshot on every successful save.
- Handles `WM_QUERYENDSESSION` / Tauri `RunEvent::ExitRequested` by flushing snapshots synchronously.
- **Tests:** external write to clean doc triggers reload; to dirty doc emits conflict; snapshot then simulated
  crash (process kill in e2e) restores untitled content on relaunch; history keeps 50 newest.
- **Commit:** `feat: add external change detection, hot exit and local history`

### Milestone 2: writer

#### Task 7: editor with live styling

**Files:** `src/lib/editor/{createEditor,liveStyle}.ts`, `src/lib/editor/Editor.svelte`.
**Produces:** `createEditor(parent: HTMLElement, doc: string, opts: EditorOpts): EditorHandle` with
`getText()`, `setText()`, `onChange(cb)`, `focus()`, `view` (CodeMirror `EditorView`).
- `liveStyle` is a ViewPlugin over the Lezer Markdown tree: heading sizes, bold/italic/code styles, syntax marks
  (`#`, `**`, backticks, link URLs) dimmed and collapsed when the caret is outside the node, revealed when inside;
  task checkboxes clickable; images previewed as a widget below their line (lazy, max 320 px tall); horizontal
  rules drawn; tables aligned with monospace cells.
- Large-file mode (> 5 MB) disables widgets outside the viewport.
- **Tests:** vitest with jsdom: caret inside `**bold**` shows marks, outside hides them; clicking a checkbox
  toggles `[ ]` to `[x]`; `bench-typing.ts` (e2e) records p95 keystroke-to-paint ≤ 8 ms on a 100 KB fixture.
- **Commit:** `feat: add live-styled Markdown editor`

#### Task 8: Markdown editing commands and paste

**Files:** `src/lib/editor/{mdCommands,tables,paste}.ts`, `src/lib/commands/builtin/{format,insert}.ts`,
`src-tauri/src/render/html_to_md.rs`.
**Produces:** `toggleInline(mark: '**'|'*'|'~~'|'`'|'=='): StateCommand`, `setHeading(level: 0..6)`,
`toggleList(kind: 'bullet'|'ordered'|'task')`, `indent/outdent`, `insertTable(rows, cols)`, `formatTable()`,
`insertLink()`, Enter continues lists and renumbers ordered lists, Tab moves between table cells;
Rust `html_to_markdown(html: String) -> String` (htmd).
- Smart paste: URL over a selection makes a link; HTML converts to Markdown; image data saves to `assets/` (A10).
- **Tests:** bold on empty selection wraps the word; toggling bold twice restores the text; Enter on empty list
  item ends the list; ordered list renumbers after deletion; table format aligns pipes; pasting `<b>x</b>` yields
  `**x**`.
- **Commit:** `feat: add Markdown editing commands and smart paste`

### Milestone 3: reader

#### Task 9: rendering and preview

**Files:** `src-tauri/src/render/{markdown,sanitize}.rs`, `src/lib/reader/{Preview.svelte,patch,codeHighlight}.ts`,
`src/lib/reader/lazy/{katex,mermaid}.ts`, `src/styles/prose.css`.
**Produces:** `#[tauri::command] fn render_markdown(text: String, opts: RenderOpts) -> RenderOut { html, headings: Vec<Heading>, has_math, has_mermaid }`.
- comrak with GFM, footnotes, front matter, alerts, math dollars, `sourcepos`; ammonia allow-list keeps
  `data-sourcepos`, `class` on code, KaTeX/Mermaid placeholders; heading slugs GitHub-style.
- Preview patches with idiomorph; code blocks highlighted with Lezer parsers loaded per language; KaTeX and Mermaid
  imported only when `has_math` / `has_mermaid`.
- **Tests:** cargo: CommonMark and GFM spec examples pass for the enabled options; `<script>` and `onerror` are
  stripped; slugs match GitHub for duplicate headings (`intro`, `intro-1`). vitest: patching keeps an expanded
  `<details>` open; Mermaid module is not requested for a document without a mermaid fence.
- **Commit:** `feat: add Rust Markdown rendering and patched preview`

#### Task 10: Markdown | Preview switch, split, scroll sync

**Files:** `src/lib/reader/ModeSwitch.svelte`, `src/lib/editor/scrollSync.ts`, `src/lib/commands/builtin/view.ts`.
**Produces:** `ui.mode: 'markdown'|'preview'`, `ui.split: boolean`, `ui.locked: boolean`; commands
`view.toggleMode` (Ctrl+E), `view.split` (Ctrl+\), `view.lock`.
- Behaviour exactly as A13 "The Markdown | Preview switch"; preview view is read-only; double-click in preview
  switches to Markdown with the caret on that block.
- **Tests:** component test: arrow keys change segment, `aria-checked` updates, indicator transform matches the
  selected index; e2e: scroll to a heading in Markdown, Ctrl+E, the same heading is at the top of Preview (±1
  line); split view scrolls both panes together.
- **Commit:** `feat: add Markdown/Preview switch with scroll sync`

### Milestone 4: Word-style shell

#### Task 11: title bar, status bar

**Files:** `src/lib/shell/{TitleBar,StatusBar}.svelte`, `src-tauri/src/lib.rs` (decorum, Mica).
**Produces:** draggable title bar with Quick Access Toolbar (configurable list of command ids), document title,
search box opening the palette; status bar items as buttons bound to commands (A5).
- **Tests:** component: QAT renders configured commands and reflects disabled state; status bar shows CRLF for a
  CRLF document and clicking it opens the EOL menu. Manual check on Windows 11: Snap Layouts appear on hover of
  maximise.
- **Commit:** `feat: add custom title bar and status bar`

#### Task 12: ribbon framework

**Files:** `src/lib/shell/ribbon/*.svelte`, `ribbon/types.ts`.
**Produces:**
```ts
export interface RibbonTabDef { id: string; label: string; keyTip: string; contextual?: (ctx) => boolean; groups: RibbonGroupDef[] }
export interface RibbonGroupDef { id: string; label: string; priority: number; items: RibbonItemDef[] }
export type RibbonItemDef =
  | { kind: 'button'; command: string; size?: 'large'|'small'; keyTip?: string }
  | { kind: 'split'; command: string; menu: string[] }
  | { kind: 'dropdown'; label: string; items: string[] }
  | { kind: 'gallery'; source: string }
  | { kind: 'custom'; component: string };
```
- Classic / Simplified / Auto-hide modes; adaptive collapse by `priority` using a ResizeObserver; KeyTips layer on
  Alt; tab underline slides with `transform`.
- **Tests:** at 1400 px all groups expanded; at 800 px lowest-priority groups render as flyout buttons; Alt shows
  tab KeyTips, then `H` shows Home command KeyTips, Esc steps back; contextual Table tab appears only with the
  caret inside a table.
- **Commit:** `feat: add adaptive ribbon with KeyTips`

#### Task 13: ribbon content

**Files:** `ribbon/tabs/{home,insert,review,view,assist,help,table,code,image}.ts`, `TableGridPicker.svelte`,
`Gallery.svelte`, remaining `commands/builtin/*.ts`.
- Implements every row of A6 as definitions over registered commands.
- **Tests:** a generated test asserts every command id referenced by any ribbon tab is registered and has an icon
  and a title; snapshot of Home tab structure; grid picker inserts a 3×4 table.
- **Commit:** `feat: add Home, Insert, Review, View, Assist, Help and contextual tabs`

#### Task 14: backstage (File)

**Files:** `src/lib/shell/backstage/*`, `src/lib/shell/backstage/pages/*`.
- Pages per A6 File table. Preferences sections: General, Editor, Preview, Suggestions, AI providers, Appearance,
  Files and saving, Keyboard shortcuts, Advanced (open `settings.json`). About per A12.
- Slides in with `motion.slow`; Esc and the back arrow return focus to the editor.
- **Tests:** e2e: File → Save as works; Recent lists the last opened file and pinning moves it to the top;
  About shows version from `tauri.conf.json` and Copy diagnostics puts text on the clipboard.
- **Commit:** `feat: add File backstage with Preferences and About`

#### Task 15: sidebars, palette, quick open

**Files:** `src/lib/shell/sidebar/*`, `CommandPalette.svelte`, `QuickOpen.svelte`,
`src-tauri/src/workspace/{index,search}.rs`.
**Produces:** `workspace_open(dir) -> Tree`, `workspace_search(query, opts) -> Vec<Match>` (`ignore` + regex),
`workspace_headings(path) -> Vec<Heading>`; Explorer (new, rename, delete to Recycle Bin via `trash`), Outline
(click to jump, drag a heading to move its whole section), Folder search.
- **Tests:** dragging H2 "B" above H2 "A" moves B's section including its subsections; search respects
  `.gitignore`; palette fuzzy-matches "sv as" to "Save as".
- **Commit:** `feat: add Explorer, Outline, search and command palette`

### Milestone 5: smart suggestions

#### Task 16: suggestion policy and quick fixes

**Files:** `src/lib/suggest/{policy.ts,QuickFixMenu.svelte}`, `src/lib/editor/diagnostics.ts`.
**Produces:** `createPolicy(opts): { canShow(kind, ctx): boolean; noteKeystroke(); noteComposition(active) ; queue(diag[]) ; release(): Diagnostic[] }`.
- Encodes rules 1 to 9 of A7.
- **Tests:** nothing shown during composition; nothing within 400 ms of a keystroke; at most 3 new underlines per
  10 s of typing; underline never on the word containing the caret; Tab inserts indent when no suggestion visible;
  ignored rule stays ignored after reload.
- **Commit:** `feat: add suggestion policy and quick-fix menu`

#### Task 17: completions

**Files:** `src/lib/editor/completions/*.ts`.
- Sources per A7 table, fed by `workspace_headings`, the folder index and a static emoji list (lazy).
- **Tests:** typing `](./` lists sibling files; `[](#` lists headings of the current doc; plain prose never opens
  the popover; ` ``` ` lists languages starting with typed letters.
- **Commit:** `feat: add context-triggered completions`

#### Task 18: lint, style, spelling

**Files:** `src-tauri/src/suggest/{mod,lint,style}.rs`, `spell/{mod,windows,macos,hunspell}.rs`.
**Produces:** `#[tauri::command] fn suggest_check(doc_id: String, blocks: Vec<BlockText>, level: Intensity) -> Vec<Diag>`;
`Diag { range, kind, rule, message, fixes: Vec<Fix> }`; block hash cache so unchanged blocks are skipped.
- Spelling: Windows `ISpellCheckerFactory`/`ISpellChecker`, macOS `NSSpellChecker`, Linux `spellbook` with a
  bundled en_US dictionary; skips code, URLs, front matter, math.
- **Tests:** heading jump H1→H3 flagged with fix "Change to H2"; missing alt flagged; broken relative link flagged;
  "the the" flagged with fix; "teh" flagged by spelling on Windows CI; code spans never flagged; unchanged blocks
  are not re-checked (cache hit counter).
- **Commit:** `feat: add Markdown hygiene, style and OS spelling checks`

#### Task 19: AI providers

**Files:** `src-tauri/src/ai/*`, Preferences "AI providers" page.
**Produces:** trait and types in A8; commands `ai_profiles_list`, `ai_profile_save(profile, key?)`,
`ai_test(profile_id)`, `ai_models(profile_id)`, `ai_run(profile_id, action, payload, channel) -> RequestId`,
`ai_cancel(RequestId)`.
- Anthropic and OpenAI-compatible SSE parsers; keys via `keyring`; 30 s idle timeout; 429 honours `retry-after`
  once.
- **Tests (wiremock-style local server):** Anthropic stream assembles text deltas in order; OpenAI stream
  assembles `choices[0].delta.content`; 401 maps to `AiError::Unauthorized`; stalled stream times out; broken JSON
  chunk yields `AiError::Malformed` without panicking; cancel stops the stream within 100 ms; key is never present
  in any value returned to the webview; `stop_reason: "refusal"` maps to `AiError::Refused`.
- **Commit:** `feat: add pluggable AI providers with keychain storage`

#### Task 20: AI writing experience

**Files:** `src/lib/editor/ghostText.ts`, `src/lib/suggest/AiResultCard.svelte`, `commands/builtin/assist.ts`.
- Assist tab actions open the result card under the selection (streamed diff; Accept, Retry, Discard); ghost text
  per A7; first-use privacy preview; per-document "Never send" toggle.
- **Tests:** accepting a card is a single undo step; typing during ghost text cancels the request; switching tab
  cancels; ghost text never appears in Quiet mode or without a configured profile.
- **Commit:** `feat: add AI rewrite cards and ghost-text continuation`

### Milestone 6: themes, export, ship

#### Task 21: theme tokens and built-in themes

**Files:** `src/lib/theme/{schema,apply}.ts`, `builtin/*.json`, `src/styles/tokens.css`.
**Produces:** `ThemeDef { name, kind: 'dark'|'light'|'hc', colors: Record<UiToken,string>, syntax: Record<MdToken,string>, preview: Record<ProseToken,string> }`;
`applyTheme(def)` writes one `<style id="mf-theme">` of custom properties; CodeMirror and preview read the same
variables, so switching never rebuilds the editor.
- Eight built-ins per A13; follow-system pairing; forced-colours fallback.
- **Tests:** every built-in defines every token; theme switch completes under 30 ms (performance mark in e2e);
  forced-colours media query removes custom backgrounds.
- **Commit:** `feat: add theme tokens and built-in themes`

#### Task 22: Theme Studio (factory)

**Files:** `src/lib/theme/{factory,contrast,vscodeImport}.ts`, `ThemeStudio.svelte`.
**Produces:** `generateTheme(seed: { kind, accent: string, paper?: string, ink?: string, name }): ThemeDef` (OKLCH
ramps for surfaces and text, signals rotated from the accent hue and clamped for contrast);
`contrastRatio(a, b): number`; `fixContrast(fg, bg, min): string`; `importVsCodeTheme(json): ThemeDef`
(maps `editor.background`, `editor.foreground`, `textLink.foreground`, `focusBorder`, sidebar and status colours,
and `tokenColors` scopes `markup.heading`, `markup.bold`, `markup.italic`, `markup.inline.raw`,
`markup.quote`, `markup.underline.link`); export/import `.markflow-theme.json`.
- Studio: pick dark/light, accent, optional paper and ink; live preview of editor, ribbon and preview side by
  side; every pair shows its contrast and auto-fixes below AA; save to user themes folder.
- **Tests:** any accent in 12 hue steps produces text/background ≥ 4.5:1 and UI borders ≥ 3:1; importing a
  sample VS Code theme sets editor background and heading colour; export then import is lossless.
- **Commit:** `feat: add Theme Studio with contrast-safe generation and VS Code import`

#### Task 23: export and print

**Files:** `src-tauri/src/render/{export_html,export_pdf,export_docx}.rs`, `src/styles/print.css`.
**Produces:** `export_html(doc_id, opts) -> PathBuf` (standalone, inlined CSS, images embedded optional),
`export_pdf(doc_id, opts)` via WebView2 `ICoreWebView2_7::PrintToPdf` on a hidden print view,
`export_docx(doc_id)` from the comrak AST with `docx-rs` (headings, lists, tables, code, links, images),
`copy_rich_text(doc_id)` via `arboard` HTML.
- **Tests:** exported HTML opens with no external requests; DOCX contains Heading1 style for `#` and a table for a
  GFM table (unzip and inspect XML); PDF file is non-empty and has the document title in metadata.
- **Commit:** `feat: add HTML, PDF and Word export`

#### Task 24: hardening, memory tuning, release

**Files:** `src-tauri/src/platform/{webview_mem,jumplist}.rs`, `tauri.conf.json` bundle and updater, i18n pass.
- MemoryUsageTargetLevel switching on minimise/restore; browser-argument list kept only where `measure-ram.ps1`
  shows a saving (record before/after in `DESIGN.md`); Jump List; NSIS installer with file associations and
  download bootstrapper; updater signed and opt-in; third-party licence generation; accessibility audit
  (keyboard-only walkthrough, screen reader smoke test with Narrator).
- **Tests / gates:** `npm run ram` passes all four A2 budgets; `bench-typing.ts` meets A15; installer ≤ 8 MB;
  Design audit and polish passes on the shell with no open findings; full e2e suite green.
- **Commit:** `chore: tune memory, add installer, updater and release checks`

---

## Self-review notes

- **Coverage:** ribbon tabs (A6 → Tasks 12, 13, 14), suggestions (A7 → 16 to 20), Markdown/Preview switch (A13 →
  10), Open/Save/Save as/About and the rest (A10, A12 → 4 to 6, 14), themes and factory (A13 → 21, 22), RAM and
  speed (A2, A15 → 1, 7, 24), compatibility (A11 → 9), custom AI endpoints (A8 → 19, 20).
- **Names checked across tasks:** `render_markdown`, `workspace_headings`, `suggest_check`, `ai_run`,
  `applyTheme`, `generateTheme`, `ui.mode` are each defined once and reused with the same signature.
- **Open verifications at implementation:** tauri-plugin-decorum Snap Layouts support on Tauri 2 current;
  comrak option names for alerts, subscript and highlight; OpenCode gateway base URL; current `anthropic-version`.

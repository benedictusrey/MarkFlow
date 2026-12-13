# MarkFlow v1.0.0: checkpoint after Milestone 3

Saved 2026-12-11. Work is paused at your request. Milestone 3 (the reader) is done. Nothing after it has started.

## Where things stand

| | |
|---|---|
| Plan | `MarkFlow_architecture.md`: Part A is the spec, Part B has 24 tasks in Milestones 0 to 6 |
| Branch | `feat/markflow-v1` (not merged, not pushed) |
| Last commit | `4811e34 fix: guard hidden editor in Preview, keep radio focus, meet switch budget` |
| Done | Tasks 1 to 10 (Milestones 0, 1, 2 and 3), each reviewed with its review findings fixed |
| Next | Task 11, title bar and status bar (start of Milestone 4, the Word-style shell) |
| Left | Tasks 11 to 24, then a final review of the whole branch, then merging |

### Milestones

| Milestone | Tasks | Status |
|---|---|---|
| M0 Foundation | 1 Scaffold and memory measurement · 2 Command registry and keymap · 3 Settings | Done |
| M1 Documents and files | 4 Encoding-aware atomic save · 5 Tabs and open/save · 6 External-change watch, hot exit, local history | Done |
| M2 Writer | 7 Live-styled editor · 8 Editing commands and smart paste | Done |
| M3 Reader | 9 Rust rendering and patched preview · 10 Markdown/Preview switch, split view, scroll sync | Done |
| M4 Word-style shell | 11 Title and status bar · 12 Ribbon framework · 13 Ribbon content · 14 File backstage · 15 Sidebars, palette, quick open | Not started |
| M5 Smart suggestions | 16 Suggestion policy · 17 Completions · 18 Lint, style, spelling · 19 AI providers · 20 AI writing | Not started |
| M6 Themes, export, ship | 21 Theme tokens · 22 Theme Studio · 23 Export and print · 24 Hardening, memory tuning, installer | Not started |

### What works today

- Open, edit, save, Save as, Save a copy, Save all, revert and close, with dirty-state prompts and a quit dialog that lists every unsaved document.
- Saving is byte-faithful: UTF-8 (with or without BOM), UTF-16 LE/BE, Windows-1252, CRLF/LF and mixed line endings. An unedited file saves byte-identical. If a save fails partway, the original file is left intact.
- The app notices when an open file changes on disk. Unsaved work survives a crash or a Windows shutdown and is restored on the next launch. Every save keeps a local history snapshot.
- A live-styled CodeMirror editor: heading sizes, Markdown marks hidden when the caret is outside them, clickable task boxes and inline image previews. Typing p95 is 3.6 ms against an 8 ms budget.
- Formatting commands with their A6 shortcuts. Lists continue and renumber; tables format, and Tab moves between cells. Smart paste turns HTML into Markdown, a URL pasted over a selection into a link, and an image into a file in `assets/`.
- Rendering in Rust (comrak) with HTML sanitising (ammonia). All 652 CommonMark 0.31.2 examples pass, as do the 22 enabled GFM extension examples. The preview supports alerts, front matter cards, footnotes, KaTeX and Mermaid (both loaded only when needed), and code highlighting.
- The Markdown | Preview switch at the right of the tab bar (Ctrl+E), split view (Ctrl+\\), lock editing, scroll sync, and double-click in Preview to jump to the source. The switch keeps your reading position and paints in 35 to 42 ms on a 100 KB document.

### Test status at 4811e34

- vitest: 26 files, 308 tests pass. cargo: 91 lib tests, 27 doc_io tests and 2 spec tests pass. `npm run check` is clean.
- The 8 end-to-end specs pass. `boot.e2e.ts` once failed on a title race in a full run and passed when run alone.
- Screenshots of the kitchen-sink preview in Dusk and Dawn were checked by hand (not kept).

## How to resume

1. Continue with Task 11 of `docs/MarkFlow_architecture.md`, from base `4811e34`.
2. For each task: implement it, review it against the plan, and fix until the review is clean. Review the whole branch once before release.

### Environment

- Bash PATH: `export PATH="$HOME/.cargo/bin:/c/Program Files/nodejs:$PATH"`
- Scripts: `npm run tauri dev`, `npm test`, `npm run check`, `npm run e2e`, `npm run ram -- -BudgetMb 120`
- End-to-end tools live in git-ignored `.tools/`: tauri-driver is in `.tools/cargo/bin`, and msedgedriver 158 (matching WebView2 158) is in `.tools/edgedriver`. A fresh clone has to reinstall both.
- Two debug-only test hooks: `MARKFLOW_TEST_DIALOG` (queued file-dialog answers) and `MARKFLOW_DATA_DIR` (keeps app data separate).
- Dev builds compile dependencies at opt-level 3 (`[profile.dev.package."*"]`), so the first debug build is slower.

## Things that need you

- `tests/e2e/specs/zz-debug.e2e.ts` is an untracked leftover containing only `export {};`. To remove it:
  ```powershell
  Remove-Item tests/e2e/specs/zz-debug.e2e.ts
  ```
- `icon/MarkFlow_icon.png` is untracked and has not been committed. The app icons come from `icon/MarkFlow_app.png`, and `icon/MarkFlow_refined.png` is committed.
- This checkpoint file is not committed.

## Key decisions (rulings R1 to R47, full text in `MarkFlow_v1.0.0_rulings.md`)

| Area | Decisions |
|---|---|
| Foundation | R1: one atomic writer · R2: one source for comrak options · R7/R9: e2e drivers pinned in `.tools/` · R8: memory gate on the private working set · R13: shortcuts match the physical key · R14: LF line endings |
| Files | R15: mixed line endings save as the majority · R16: hand-written UTF-16 encoding · R17: flag decodes that don't round-trip · R18: ReplaceFileW keeps file attributes · R22: a lossy document saves via Save as · R23: refuse Save as onto a path open in another tab |
| Recovery | R24: watch parent folders and ignore the app's own writes · R25: hot-exit design · R26: diff view · R27: history recorded on save · R28: untitled tab named after its first heading |
| Editor | R29: one EditorView, a separate EditorState per document · R30: fonts · R32: image access granted by the backend only · R34: list continuation · R35/R37: image commands accept only known paths, take a raw body and run async · R36: one `activeEditor()` accessor |
| Reader | R38: minimal front matter reader · R39: spec suites stored with the tests · R40: link routing with a scheme allow-list · R41: lazy highlighting; Mermaid in strict mode · R43: the editor stays mounted (inert) in Preview · R44: split view and scroll sync · R46: documents over 5 MB show "Render preview" · R47: the switch paints the cached render of the same document first, then the fresh one |
| Later tasks | R3 to R6: placeholder rules for Assist, Review, Preferences and Export until Tasks 16 to 23 fill them in |

## Deferred minor findings (for the final review)

These are small, non-blocking issues the reviews left open.

- **Size and memory:** lang-markdown bundles lang-html/css/js (main chunk about 664 KB). The lazy chunks bring `dist/assets` to about 7.9 MB uncompressed, so Task 24 must check the 8 MB installer budget. Mermaid nests its own copy of KaTeX.
- **Security and privacy:** `doc_open` accepts any path the webview sends. Remote images load and can act as trackers (a setting is planned in Task 14). `data-sourcepos` is allowed on raw HTML.
- **Robustness:** the WM_ENDSESSION path has never run in a real shutdown. The symlink save path is untested on this machine. Tables inside blockquotes or lists get mangled. Raw HTML nested more than 600 levels deep is dropped from the preview.
- **Shell follow-ups for Milestone 4:** `historyKeymap` Mod-u/Alt-u may clash with app shortcuts. `insertTable` rows include the header row, and the Task 13 grid picker must match. `edit.pastePlain` from the ribbon may trigger a clipboard prompt. Preferences should name a broken settings section.
- **Preview polish:** the position may sit briefly offset between the stale paint and the fresh one. The render cache is not dropped when a document closes. Mermaid needs a redraw on theme change (Task 21).
- **Tooling:** `npm test` is Windows-only. Clippy reports a pre-existing lint in `platform/session.rs`.

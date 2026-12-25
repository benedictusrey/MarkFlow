# File pages and writing view: implementation plan

> **For agentic workers:** use superpowers:executing-plans. Steps use checkboxes.

**Goal:** the File pages and the main window look finished, and typing and scrolling look smooth, with nothing lost.

**Architecture:** shared parts (`Sheet`, `DocCard`, `Action`, the `.bs-group` rules in `Backstage.svelte`) carry the look;
pages only arrange them. Editor changes are three small extensions.

**Tech stack:** Svelte 5, CodeMirror 6, CSS tokens, vitest, WebdriverIO.

**Spec:** `docs/superpowers/specs/2026-12-25-file-pages-and-writing-view-design.md`

## Global constraints

- Accessible names, roles and `data-*` hooks used by tests do not change.
- Animate only `transform` and `opacity`, at the motion tokens. Colours only from tokens.
- Typing p95 ≤ 8 ms, idle ≤ 120 MB.

## Review focus

1. An empty document: the sheet, the hint and the caret must all look right (Task 1, Task 4 tests).
2. A very long first line or a path of 200 characters: cut with an ellipsis, no sideways scroll (Task 1 test, screenshots).
3. A 5 MB document: the sheet reads only the start of the text (Task 1 test).
4. Text that looks like HTML in a sheet stays text (Task 1 test).
5. A narrow window (800 px): the document card goes away, the actions stay (screenshots).

### Task 1: the sheet
Files: `backstage/sheet.ts`, `parts/Sheet.svelte`, `parts/DocCard.svelte`, `sheet.test.ts`.
Produces `sheetLines(text: string, max = 40): Array<{ kind: 'h1'|'h2'|'h3'|'li'|'quote'|'code'|'p'|'gap'; text: string }>`.
- [ ] Tests: front matter skipped; marks stripped; at most `max` lines; reads at most 6,000 characters; HTML kept as text.
- [ ] Implement, run, commit.

### Task 2: frame, rows and pages
Files: `Backstage.svelte`, `Action.svelte`, all ten pages, `format.ts` (`formatWhen(ms, now)`), `tokens.css` (`--text-xl`).
- [ ] Test `formatWhen`: today is a time, this year a day and month, older a full date.
- [ ] Rebuild; `npx vitest run src/lib/shell/backstage` passes; commit.

### Task 3: settings controls
Files: `ToggleRow`, `ChoiceRow`, `NumberRow`, sections with their own controls.
- [ ] `preferences.test.ts` and `AiSection.test.ts` pass unchanged; commit.

### Task 4: main window
Files: `Ribbon`, `Gallery`, `DocTabs`, `theme.ts`, `createEditor.ts`, `Preview.svelte`, `caretGlide.ts`.
- [ ] Tests: caret glide (4 cases); the empty hint is not part of the document text and goes with the first letter.
- [ ] Commit.

### Task 5: scrolling
- [ ] Measure 1.1.0 and each candidate with the same script; keep only what measures better.

### Task 6: prove it
- [ ] Critique both surfaces from screenshots in Dusk, Dawn and one more theme, at 1200 and 800 px; fix; score again.
- [ ] All unit, Rust and end-to-end tests, type check, memory, typing budget; build the installer.

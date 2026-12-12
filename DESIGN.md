# MarkFlow: design system ("Night current")

Source of truth for tokens: `src/styles/tokens.css` (colour, type, spacing, radius) and `src/styles/motion.css`.

## Visual world

Taken from the icon: deep navy ink and paper surfaces, with the ribbon colours (blue, teal, coral, violet) used
one at a time as functional signals. The multi-colour ribbon gradient appears only in the app icon and the About
page mark, never in UI chrome. Chrome is quiet and familiar (Windows 11 proportions, 4/8 px radii); the writing
surface is where care shows.

## Rules adopted

- Every colour and font goes through tokens; no literals outside `tokens.css` and theme JSON.
- No `transition: all`; animate only `transform` and `opacity`; durations from the motion tokens only.
- `:focus-visible` on every control, appearing instantly.
- Reduced-motion fallbacks.
- No tracked-caps or small-caps labels; group labels are sentence case, one step smaller, muted.
- No card inside a card; no emoji as icons; no decorative status dots (the unsaved dot is functional); no modal
  where an inline bar works.

## Typography

| Role | Face | Size / line height |
|---|---|---|
| UI | Segoe UI Variable (system-ui fallback; zero bytes shipped) | 13 px base, scale 11 / 12 / 13 / 14.5 / 16 |
| Writing (editor) | iA Writer Quattro (SIL OFL, bundled woff2 subset) | 16 px default, 1.65 line height, 72ch measure |
| Code and syntax marks | JetBrains Mono (SIL OFL, bundled, regular + bold) | 0.9em of context |
| Preview body | Sans (system) or Serif (Source Serif 4, OFL, bundled variable) | 17 px, 1.7, 68ch |

Live-styled heading sizes in the editor: H1 1.75em, H2 1.45em, H3 1.25em, H4 1.1em, H5 and H6 1em; weight 650.
Fonts total under 700 KB. The editor uses `--font-writing` and `--font-code` (latin woff2 subsets from @fontsource, declared in `src/styles/fonts.css`); the selection colour is `--selection`.

## Spacing and shape

4 px base: 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48. Radius 4 (controls), 6 (menus, popovers), 8 (dialogs,
backstage panels). Popover shadow: `0 8px 24px rgb(0 0 0 / .28)` plus a 1 px border token.

## Colour tokens

Seeds for the default themes; the theme factory derives the rest and enforces contrast.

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

CSS custom properties use dashes: `--bg-editor`, `--signal-teal`, and so on. Dusk is the default; Dawn applies
under `[data-theme="dawn"]`.

Built-in themes (8): **Dusk** and **Dawn** (defaults, follow system), **Linen** (warm paper, sepia ink, for long
reading), **Graphite** (neutral grey dark), **Tidewater** (deep teal dark), **Fjord** (cool blue-grey light),
**High contrast dark**, **High contrast light**. Windows forced-colours mode is respected.

## Motion

Snappy: users are in flow.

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

## The Markdown | Preview switch (signature control)

A two-segment control, 28 px tall, 4 px radius track in `bg.panel` with a 1 px `border.subtle`; the selected
segment is a raised pill in `bg.elevated` with a subtle shadow, sliding between segments with
`transform: translateX` at `motion.base` (0 ms when switched by keyboard). Each segment has an icon (code
brackets / open book) and a label; labels hide below 900 px window width, icons stay, tooltips carry the
shortcut. Arrow keys move between segments (ARIA `radiogroup`). Switching keeps the reading position: the block
at the top of the viewport (mapped through comrak `data-sourcepos`) stays at the top in the other view. A split
toggle sits beside it.

## Component states

Every control has default, hover, active (pressed), focus-visible, disabled, checked (for toggles) and, where it
applies, loading and error. Ribbon toggles show checked with an accent-tinted background and a 2 px accent
underline.

## Copy voice

Sentence case everywhere; buttons are verbs ("Save", "Save as…", "Load from disk"); errors say what happened and
what to do ("Couldn't save Notes.md: the file is read-only. Save a copy somewhere else?"); no exclamation marks,
no jokes in errors.

## Measurements

### 2026-12-11: empty shell RAM baseline

Release build of the Task 1 shell (`npm run ram -- -BudgetMb 120`, 10 s after launch, `scripts/measure-ram.ps1`),
WebView2 158.0.4370.61, Windows 11, process tree of `markflow.exe` plus six `msedgewebview2.exe` children.

| Metric | Result |
|---|---|
| Total private working set (`WorkingSetPrivate`, the gated figure, per A2) | 70.5 MB (82.1 MB in an earlier run) |
| Total private memory (committed, `PrivateMemorySize64`, reference only) | 153.3 MB (176.5 to 205 MB in earlier runs) |
| Budget | 120 MB on private working set: passes |

### 2026-12-13: WebView2 memory tuning (Task 24b)

Release builds, `scripts/measure-ram.ps1` (private working set of `markflow.exe` and its `msedgewebview2.exe`
children), WebView2 158.0.4370.61, Windows 11. Fixtures: a 50 KB document (`makeFixture(50_000)` from
`scripts/bench-typing.ts`) and a 1 MB one with 12 Mermaid diagrams and 24 KaTeX formulas, each opened from the
command line (`-Open`). Preview is reached with Ctrl+E (`-Preview`); the minimised scenario minimises the window
with Win32 `ShowWindow(SW_MINIMIZE)` 10 s after launch and measures 30 s later (`-Minimize`). Three runs each;
run-to-run noise is about ±3 MB.

| Scenario | Budget (A2) | Before (HEAD 1c2c337) | After (MemoryUsageTargetLevel) |
|---|---|---|---|
| Idle, 50 KB document, Markdown | ≤ 120 MB | 121.8 / 122.4 / 122.5 MB | 123.7 / 123.7 / 126.2 MB (unchanged: the level is Normal while shown) |
| 1 MB document in Preview, Mermaid and KaTeX | ≤ 180 MB | 319.3 / 319.4 / 341.3 MB | 321.4 / 327.6 / 336.8 MB |
| Minimised 30 s | ≤ 60 MB | 114.1 / 114.5 / 119.5 MB | 24.1 / 24.2 / 24.3 MB |

**MemoryUsageTargetLevel.** `ICoreWebView2_19::put_MemoryUsageTargetLevel(LOW)` when the main window is minimised
or hidden, NORMAL when it is shown again (`src-tauri/src/platform/webview_mem.rs`). Minimised drops from about
115 MB to 24 MB: kept.

**Browser arguments.** Tried through `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` on the same exe, every variant with
wry's own defaults (`--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection`,
`--autoplay-policy=no-user-gesture-required`), idle scenario:

| Variant (added to the defaults) | Idle, mean of runs | Kept? |
|---|---|---|
| none (wry defaults) | 124.8 MB (16 runs over four batches) | — |
| `Translate,msEdgeTranslate` disabled | 123.7 MB (3) | no: within noise |
| `--disable-background-networking` | 123.2 MB (3) | no: within noise |
| `SpareRendererForSitePerProcess` disabled | 123.9 MB (3) | no |
| `AutofillServerCommunication,OptimizationHints,MediaRouter,msEdgeShoppingAssistant,msEdgeCollections` disabled | 125.4 MB (3) | no |
| `--no-pings` | 124.8 MB (3) | no |
| `--disable-component-update` | 122.5 MB (3) | no: it also stops security components (CRLSet revocation lists) from updating |
| the five features, `--no-pings` and `--disable-component-update` | 120.8 MB (11) | no: the saving is `--disable-component-update`'s |
| the same plus `Translate` and `--disable-background-networking` | 119.5 MB (5) | no: as above |
| the same without `--disable-component-update` | 124.2 MB (5) vs 124.4 MB for the defaults in that batch | no saving |
| `--disable-gpu` | 114.1 MB (3) | no: software compositing for the whole UI trades GPU memory for CPU per frame, a risk to the A15 typing and switch budgets |

No argument is added: `additionalBrowserArgs` stays unset, so wry's defaults apply. If one is added later it must
repeat wry's defaults (setting it replaces them), and the hidden PDF export window repeats it
(`webview_mem::main_browser_args`); a Rust test checks both and refuses security-weakening flags.

**Open against the budgets.** Idle is 2 to 6 MB over 120 MB with a 50 KB document (the 70.5 MB of 2026-12-11 was the
empty Task 1 shell), and the 1 MB Preview is about 140 MB over 180 MB: the renderer holds about 240 MB for that
page (the DOM of 1 MB of Markdown plus Mermaid and KaTeX). Neither moves with WebView2 settings; both are for the
release gates (Task 24c).

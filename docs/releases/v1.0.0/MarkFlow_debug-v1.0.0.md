# MarkFlow debug build storage: v1.0.0 record

A reminder for every future version: the Rust debug build folder grows without limit, and nothing cleans
it up on its own. Read this before starting work on a new version, and clean up after each release.

## What happened in v1.0.0

Measured on 2026-12-13, after v1.0.0 was merged to `main` (commit `50fda35`) and the installer was built.

| Folder | Size | What it is |
|---|---|---|
| `MarkFlow\` (whole project) | 115 GB | |
| `src-tauri\target\` | 115 GB | all Rust build output |
| `src-tauri\target\debug\` | **106 GB** | debug builds (`npm test`, `cargo test`, e2e builds) |
| `debug\build\markflow\` | 66 GB | 234 copies of the compiled app library |
| `debug\incremental\` | 24 GB | 187 incremental-compile caches |
| `debug\build\` (all other crates) | 15 GB | build output of Tauri, windows and the other dependencies |
| `debug\markflow_lib.lib`, `libmarkflow_lib.rlib` | 1.6 GB | the current app library |
| `src-tauri\target\release\` | 8.7 GB | release build; it holds the installer, so it was kept |
| `node_modules\` | 600 MB | front-end dependencies |
| `.tools\` | 47 MB | pinned msedgedriver for e2e |

The source code itself is a few megabytes. Everything over 100 GB was build output that can be regenerated.

## Why it grows

- Cargo 1.100 (the toolchain used for v1.0.0, see `cargo --version`) keeps each compiled build of the app library
  in its own folder, `target\debug\build\markflow\<hash>\out\`. One copy holds `markflow_lib.lib` (1.1 GB),
  `libmarkflow_lib.rlib` (520 MB) and `markflow_lib.pdb` (127 MB), about **1.8 GB per copy**.
- Any change to Rust code, `Cargo.toml`, `tauri.conf.json`, the capabilities or a feature flag makes a new
  `<hash>` folder. **Cargo never deletes the old ones.**
- v1.0.0 had 104 commits over three days (2026-12-11 to 2026-12-13), with many `cargo test` runs and rebuilds per
  task. That left 234 copies (66 GB), plus 187 incremental caches (24 GB).
- Building with different features also makes separate copies: `npm run ram` builds with
  `--features isolated-data`, and the normal builds don't.

Expect about **1.8 GB per Rust rebuild** of the app. A version with as much Rust work as v1.0.0 can fill 100 GB again.

## What needs the debug folder, and how to get it back

Deleting `target\debug\` loses nothing that can't be rebuilt. The first build afterwards is slower, about
5 to 10 minutes, because every dependency compiles again.

| Need | Command (PowerShell, in `MarkFlow\`) | Notes |
|---|---|---|
| Rust tests | `cargo test --manifest-path src-tauri/Cargo.toml` | rebuilds `target\debug` on its own |
| All unit tests | `npm test` | vitest, then cargo test |
| e2e tests | `npx tauri build --debug --no-bundle`, then `npm run e2e` | e2e needs a debug exe that includes the front end; `cargo test` overwrites the exe without it, so always rebuild before e2e |
| Run the app in development | `npm run tauri dev` | |
| RAM budgets | `npm run ram` | builds into `target\release` with `--features isolated-data` |
| Installer | `npx tauri build` | `target\release\bundle\nsis\MarkFlow_<version>_x64-setup.exe` |

## How to clean up

Close MarkFlow and any running `npm run tauri dev` first, because a running exe keeps its files locked.

Check the size:

```powershell
"{0:N1} GB" -f ((Get-ChildItem src-tauri\target\debug -Recurse -File -Force | Measure-Object Length -Sum).Sum / 1GB)
```

Delete the debug build (safe at any time, everything regenerates):

```powershell
cargo clean --manifest-path src-tauri/Cargo.toml --profile dev
```

Delete the release build as well. **Copy the installer out first**, because this deletes it:

```powershell
Copy-Item src-tauri\target\release\bundle\nsis\*.exe releases\
cargo clean --manifest-path src-tauri/Cargo.toml --release
```

Delete everything Rust built, debug and release together:

```powershell
cargo clean --manifest-path src-tauri/Cargo.toml
```

Never delete `src-tauri\src`, `src-tauri\icons`, `src-tauri\Cargo.lock` or `.tools\`. They are source, the
icons, the pinned dependency versions and the e2e driver, and none of them is build output.

## Checklist for each future version

1. **Before starting:** run the size check. If `target\debug` is over about 20 GB, run
   `cargo clean --profile dev` (the command above).
2. **During the work:** check the size every day or two on a busy Rust week. Clean whenever it gets large.
   A clean costs only one slow build.
3. **After the release:** copy the installer out of `target\release\bundle\nsis\` into `releases\`
   (git-ignored), then clean both profiles with `cargo clean`.
4. **Record the version:** add `docs/releases/v<version>/MarkFlow_debug-v<version>.md` with the sizes
   measured before cleaning, next to that version's checkpoint and rulings.

## v1.0.0 cleanup log

- 2026-12-13: deleted `src-tauri\target\debug\` with `cargo clean --profile dev` (106 GB).
  The first run stopped at 38 GB left with "file is being used by another process" (os error 32). The lock went
  away on its own, and running the same command again removed the rest (38,164 files, 37.9 GiB). If that
  happens, close the app and wait a moment, then run it again.
  `src-tauri\target\release\` (8.7 GB, holding `MarkFlow_1.0.0_x64-setup.exe`) was kept.
  After the clean, `src-tauri\target\` is 8.7 GB, down from 115 GB.
- 2026-12-13, folder tidy-up: copied `MarkFlow_1.0.0_x64-setup.exe` into `releases\`, then deleted all of
  `src-tauri\target\` with `cargo clean` (8.6 GiB, including the obsolete 0.1.0 installer). Also deleted `dist\`
  (front-end build output, 9.3 MB) and the local build workspace (13 MB). Project size went from 115 GB to under 1 GB.

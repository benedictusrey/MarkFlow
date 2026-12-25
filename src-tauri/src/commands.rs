//! App-level commands: native file pickers and launch arguments.
use serde::Deserialize;
use std::path::PathBuf;
use crate::host::dialog::{DialogExt, FileDialogBuilder, FilePath};

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PickKind {
    File,
    /// An image to insert: PNG, JPEG, GIF or WebP. What the user picks may be copied beside the document.
    Image,
    Folder,
}

/// Scripted dialog answers for end-to-end tests. Debug builds only: release builds do not contain it.
/// `MARKFLOW_TEST_DIALOG` names a JSON file holding an array of responses, each an array of paths or
/// null (cancel). Every dialog call consumes the next response; an exhausted list cancels.
#[cfg(debug_assertions)]
mod scripted {
    use std::path::PathBuf;

    pub fn next() -> Option<Option<Vec<PathBuf>>> {
        let file = std::env::var_os("MARKFLOW_TEST_DIALOG")?;
        Some(pop(std::path::Path::new(&file)))
    }

    pub fn pop(file: &std::path::Path) -> Option<Vec<PathBuf>> {
        let text = std::fs::read_to_string(file).ok()?;
        let mut all: Vec<Option<Vec<PathBuf>>> = serde_json::from_str(&text).ok()?;
        if all.is_empty() {
            return None;
        }
        let first = all.remove(0);
        let _ = std::fs::write(file, serde_json::to_string(&all).unwrap_or_else(|_| "[]".into()));
        first
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn pops_responses_in_order_then_cancels() {
            let d = tempfile::tempdir().unwrap();
            let f = d.path().join("dialog.json");
            std::fs::write(&f, r#"[["C:/a.md"], null, ["C:/b.md","C:/c.md"]]"#).unwrap();
            assert_eq!(pop(&f), Some(vec![PathBuf::from("C:/a.md")]));
            assert_eq!(pop(&f), None);
            assert_eq!(pop(&f).map(|v| v.len()), Some(2));
            assert_eq!(pop(&f), None);
        }
    }
}

fn add_filters<R: tauri::Runtime>(b: FileDialogBuilder<R>) -> FileDialogBuilder<R> {
    use crate::i18n::t;
    b.add_filter(t("dialog.filter.markdown"), &["md", "markdown", "mdown", "mkd"]).add_filter(t("dialog.filter.text"), &["txt"]).add_filter(t("dialog.filter.all"), &["*"])
}

/// Opening also takes Word documents; saving must not (a .docx holding Markdown is no Word document).
fn add_open_filters<R: tauri::Runtime>(b: FileDialogBuilder<R>) -> FileDialogBuilder<R> {
    use crate::i18n::t;
    b.add_filter(t("dialog.filter.documents"), &["md", "markdown", "mdown", "mkd", "txt", "docx"]).add_filter(t("dialog.filter.word"), &["docx"]).add_filter(t("dialog.filter.all"), &["*"])
}

fn add_theme_filters<R: tauri::Runtime>(b: FileDialogBuilder<R>) -> FileDialogBuilder<R> {
    b.add_filter(crate::i18n::t("dialog.filter.theme"), &["json", "jsonc"])
}

fn add_image_filters<R: tauri::Runtime>(b: FileDialogBuilder<R>) -> FileDialogBuilder<R> {
    b.add_filter(crate::i18n::t("dialog.filter.images"), &["png", "jpg", "jpeg", "gif", "webp"])
}

/// The files the user picked in a native dialog may be copied by `image_import` (once each), as dropped ones are.
fn note_picked(app: &crate::host::AppHandle, paths: &[PathBuf]) {
    use tauri::Manager;
    if let Some(k) = app.try_state::<crate::doc::image::KnownPaths>() {
        k.note_drop(paths);
    }
}

/// What the user picked becomes usable: an image may be copied once (`image_import`); a file or folder is granted
/// (R131), a folder with everything below it.
fn note_dialog_pick(app: &crate::host::AppHandle, kind: PickKind, picked: &[PathBuf]) {
    match kind {
        PickKind::Image => note_picked(app, picked),
        PickKind::File => {
            use tauri::Manager;
            if let Some(g) = app.try_state::<crate::grants::Grants>() {
                for p in picked {
                    g.grant_file(p);
                }
            }
        }
        PickKind::Folder => {
            use tauri::Manager;
            if let Some(g) = app.try_state::<crate::grants::Grants>() {
                for p in picked {
                    g.grant_root(p);
                }
            }
        }
    }
}

/// The Save as target the user chose is granted (it may not exist yet).
fn note_save_target(app: &crate::host::AppHandle, path: Option<&PathBuf>) {
    use tauri::Manager;
    if let (Some(p), Some(g)) = (path, app.try_state::<crate::grants::Grants>()) {
        g.grant_file(p);
    }
}

fn into_paths(v: Vec<FilePath>) -> Vec<PathBuf> {
    v.into_iter().filter_map(|p| p.into_path().ok()).collect()
}

/// The native open dialog for a theme file, opened by the backend itself: the page never names a path. `None` when cancelled.
pub async fn pick_theme_file(app: &crate::host::AppHandle) -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(scripted) = scripted::next() {
        return scripted.and_then(|v| v.into_iter().next());
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || add_theme_filters(app.dialog().file()).blocking_pick_file().and_then(|p| p.into_path().ok()))
        .await
        .ok()
        .flatten()
}

/// The native save dialog for an exported theme, with `name` suggested. `None` when cancelled.
pub async fn save_theme_file(app: &crate::host::AppHandle, name: String) -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(scripted) = scripted::next() {
        return scripted.and_then(|v| v.into_iter().next());
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || add_theme_filters(app.dialog().file()).set_file_name(name).blocking_save_file().and_then(|p| p.into_path().ok()))
        .await
        .ok()
        .flatten()
}

/// The native save dialog for an export (`ext` is `html`, `pdf` or `docx`), opened by the backend: the page never names
/// the target. `name` is suggested, in `dir` when given. `None` when cancelled. The scripted answers of debug builds
/// (`MARKFLOW_TEST_DIALOG`) stand in for it in end-to-end tests; release builds do not contain them.
pub async fn save_export_file(app: &crate::host::AppHandle, name: String, ext: &'static str, dir: Option<PathBuf>) -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(scripted) = scripted::next() {
        return scripted.and_then(|v| v.into_iter().next());
    }
    let label = crate::i18n::t(match ext {
        "html" => "dialog.filter.html",
        "pdf" => "dialog.filter.pdf",
        _ => "dialog.filter.docx",
    });
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut b = app.dialog().file().add_filter(label, &[ext]).set_file_name(name);
        if let Some(dir) = dir.filter(|d| d.is_dir()) {
            b = b.set_directory(dir);
        }
        b.blocking_save_file().and_then(|p| p.into_path().ok())
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
pub async fn dialog_open(app: crate::host::AppHandle, kind: PickKind, multiple: bool) -> Result<Vec<PathBuf>, String> {
    #[cfg(debug_assertions)]
    if let Some(scripted) = scripted::next() {
        let picked = scripted.unwrap_or_default();
        note_dialog_pick(&app, kind, &picked);
        return Ok(picked);
    }
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let b = app.dialog().file();
        let picked = match (kind, multiple) {
            (PickKind::Folder, _) => b.blocking_pick_folder().map(|p| into_paths(vec![p])).unwrap_or_default(),
            (PickKind::File, true) => add_open_filters(b).blocking_pick_files().map(into_paths).unwrap_or_default(),
            (PickKind::File, false) => add_open_filters(b).blocking_pick_file().map(|p| into_paths(vec![p])).unwrap_or_default(),
            (PickKind::Image, true) => add_image_filters(b).blocking_pick_files().map(into_paths).unwrap_or_default(),
            (PickKind::Image, false) => add_image_filters(b).blocking_pick_file().map(|p| into_paths(vec![p])).unwrap_or_default(),
        };
        note_dialog_pick(&handle, kind, &picked);
        Ok(picked)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn dialog_save(app: crate::host::AppHandle, default_name: String, default_dir: Option<PathBuf>) -> Result<Option<PathBuf>, String> {
    #[cfg(debug_assertions)]
    if let Some(scripted) = scripted::next() {
        let picked = scripted.and_then(|v| v.into_iter().next());
        note_save_target(&app, picked.as_ref());
        return Ok(picked);
    }
    let handle = app.clone();
    // `default_dir` only says where the dialog starts; the user still chooses, and only that choice is granted. A
    // folder on a drive or share nothing granted lives on is dropped unread (the dialog would browse it, R138).
    let default_dir = {
        use tauri::Manager;
        default_dir.filter(|d| app.try_state::<crate::grants::Grants>().is_some_and(|g| g.plausible(d)))
    };
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut b = add_filters(app.dialog().file()).set_file_name(default_name);
        if let Some(dir) = default_dir {
            b = b.set_directory(dir);
        }
        b.blocking_save_file().and_then(|p| p.into_path().ok())
    })
    .await
    .map_err(|e| e.to_string())?;
    note_save_target(&handle, picked.as_ref());
    Ok(picked)
}

/// Paths from a process argument list: flags are skipped, relative paths resolve against `cwd`.
pub fn paths_from_args<I: IntoIterator<Item = String>>(args: I, cwd: Option<&std::path::Path>) -> Vec<String> {
    args.into_iter()
        .filter(|a| !a.is_empty() && !a.starts_with('-'))
        .map(|a| match cwd {
            Some(c) if std::path::Path::new(&a).is_relative() => c.join(&a).to_string_lossy().into_owned(),
            _ => a,
        })
        .collect()
}

/// The folder of `file` that may be opened to the asset protocol so a document's images preview: its
/// canonical parent, unless that is a drive root or the user's profile folder itself (too broad).
pub fn asset_dir_for(file: &std::path::Path, profile: Option<&std::path::Path>) -> Option<PathBuf> {
    let dir = file.parent()?.canonicalize().ok()?;
    if dir.parent().is_none() {
        return None;
    }
    if let Some(p) = profile.and_then(|p| p.canonicalize().ok()) {
        if dir == p {
            return None;
        }
    }
    Some(dir)
}

/// Open the asset protocol to the folder of a document the user opened or saved. The static scope in
/// tauri.conf.json is empty; the backend adds folders itself, so the webview cannot ask for arbitrary ones.
pub fn grant_asset_dir(app: &crate::host::AppHandle, file: &std::path::Path) {
    use tauri::Manager;
    let profile = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    if let Some(dir) = asset_dir_for(file, profile.as_deref()) {
        let _ = app.asset_protocol_scope().allow_directory(dir, true);
    }
}

/// Schemes a link in a document may open outside the app.
pub fn external_url(url: &str) -> Option<String> {
    let u = url.trim();
    if u.chars().any(char::is_control) {
        return None;
    }
    let parsed = url::Url::parse(u).ok()?;
    let ok = match parsed.scheme() {
        "http" | "https" => parsed.host_str().is_some_and(|h| !h.is_empty()),
        "mailto" => true,
        _ => false,
    };
    // The string that was checked is the string that gets opened.
    ok.then(|| parsed.into())
}

/// Open a link from the preview in the default browser or mail client, after re-checking its scheme.
#[tauri::command]
pub fn open_external(app: crate::host::AppHandle, url: String) -> Result<(), String> {
    let Some(checked) = external_url(&url) else {
        return Err("This kind of link cannot be opened.".into());
    };
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_url(checked, None::<&str>).map_err(|e| e.to_string())
}

/// Show a granted file or folder in the system's file manager, selected.
#[tauri::command]
pub fn path_reveal(app: crate::host::AppHandle, path: PathBuf, grants: tauri::State<'_, crate::grants::Grants>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let real = grants.check(&path).map_err(|e| e.to_string())?;
    app.opener().reveal_item_in_dir(real).map_err(|e| e.to_string())
}

/// Files named on the command line when the app was launched. They are granted (R131).
#[tauri::command]
pub fn startup_paths(app: crate::host::AppHandle) -> Vec<String> {
    let paths = paths_from_args(std::env::args().skip(1), std::env::current_dir().ok().as_deref());
    crate::grants::grant_paths(&app, &paths);
    paths
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn external_scheme_allow_list() {
        assert!(external_url("https://example.com/a?b=1").is_some());
        assert_eq!(external_url("HTTPS://x.y").as_deref(), Some("https://x.y/"));
        assert_eq!(external_url("  https://x.y/a  ").as_deref(), Some("https://x.y/a"));
        assert_eq!(external_url("mailto:a@b.c").as_deref(), Some("mailto:a@b.c"));
        assert!(external_url("HTTP://example.com").is_some());
        for bad in ["https://", "http:///", "https:", "custom://x", "file:x", "javascript:alert(1)", "file:///c:/x", "data:text/html,x", "vbscript:x", "ftp://x", "ms-settings:", "\\\\host\\share", "https://x\n.com", ""] {
            assert!(external_url(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn asset_dir_is_the_canonical_parent_but_never_a_root_or_the_profile() {
        let d = tempfile::tempdir().unwrap();
        let sub = d.path().join("notes");
        std::fs::create_dir(&sub).unwrap();
        let file = sub.join("a.md");
        assert_eq!(asset_dir_for(&file, None), Some(sub.canonicalize().unwrap()));
        // A file straight in the profile folder would open the whole profile.
        assert_eq!(asset_dir_for(&sub.join("a.md"), Some(&sub)), None);
        assert_eq!(asset_dir_for(&d.path().join("b.md"), Some(d.path())), None);
        // A file in a missing folder, or in a drive root, gets nothing.
        assert_eq!(asset_dir_for(&d.path().join("missing").join("a.md"), None), None);
        let root = d.path().canonicalize().unwrap().ancestors().last().unwrap().to_path_buf();
        assert_eq!(asset_dir_for(&root.join("a.md"), None), None);
    }

    #[test]
    fn args_skip_flags_and_resolve_relative_paths() {
        let (abs, cwd) = if cfg!(windows) { ("C:/abs/x.md", "C:/work") } else { ("/abs/x.md", "/work") };
        let args = ["--flag", "notes.md", abs, ""].map(String::from);
        let out = paths_from_args(args, Some(std::path::Path::new(cwd)));
        assert_eq!(out.len(), 2);
        assert!(out[0].ends_with("notes.md") && out[0].contains("work"));
        assert_eq!(out[1], abs);
    }
}

//! App-level commands: native file pickers and launch arguments.
use serde::Deserialize;
use std::path::PathBuf;
use tauri_plugin_dialog::{DialogExt, FilePath};

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PickKind {
    File,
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

fn add_filters<R: tauri::Runtime>(b: tauri_plugin_dialog::FileDialogBuilder<R>) -> tauri_plugin_dialog::FileDialogBuilder<R> {
    b.add_filter("Markdown", &["md", "markdown", "mdown", "mkd"]).add_filter("Text", &["txt"]).add_filter("All files", &["*"])
}

fn into_paths(v: Vec<FilePath>) -> Vec<PathBuf> {
    v.into_iter().filter_map(|p| p.into_path().ok()).collect()
}

#[tauri::command]
pub async fn dialog_open(app: tauri::AppHandle, kind: PickKind, multiple: bool) -> Result<Vec<PathBuf>, String> {
    #[cfg(debug_assertions)]
    if let Some(scripted) = scripted::next() {
        return Ok(scripted.unwrap_or_default());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let b = app.dialog().file();
        Ok(match (kind, multiple) {
            (PickKind::Folder, _) => b.blocking_pick_folder().map(|p| into_paths(vec![p])).unwrap_or_default(),
            (PickKind::File, true) => add_filters(b).blocking_pick_files().map(into_paths).unwrap_or_default(),
            (PickKind::File, false) => add_filters(b).blocking_pick_file().map(|p| into_paths(vec![p])).unwrap_or_default(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn dialog_save(app: tauri::AppHandle, default_name: String, default_dir: Option<PathBuf>) -> Result<Option<PathBuf>, String> {
    #[cfg(debug_assertions)]
    if let Some(scripted) = scripted::next() {
        return Ok(scripted.and_then(|v| v.into_iter().next()));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut b = add_filters(app.dialog().file()).set_file_name(default_name);
        if let Some(dir) = default_dir {
            b = b.set_directory(dir);
        }
        Ok(b.blocking_save_file().and_then(|p| p.into_path().ok()))
    })
    .await
    .map_err(|e| e.to_string())?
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

/// Opens the asset protocol to a folder (and below) so the editor can preview the images next to a document.
/// The static scope in tauri.conf.json is empty; folders are added here as documents become active.
pub fn check_asset_dir(dir: &std::path::Path) -> Result<(), String> {
    if dir.is_absolute() && dir.is_dir() {
        Ok(())
    } else {
        Err("Not an existing absolute folder.".into())
    }
}

#[tauri::command]
pub fn asset_allow_dir(app: tauri::AppHandle, dir: PathBuf) -> Result<(), String> {
    use tauri::Manager;
    check_asset_dir(&dir)?;
    app.asset_protocol_scope().allow_directory(dir, true).map_err(|e| e.to_string())
}

/// Files named on the command line when the app was launched.
#[tauri::command]
pub fn startup_paths() -> Vec<String> {
    paths_from_args(std::env::args().skip(1), None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asset_dir_must_be_an_existing_absolute_folder() {
        let d = tempfile::tempdir().unwrap();
        assert!(check_asset_dir(d.path()).is_ok());
        assert!(check_asset_dir(&d.path().join("missing")).is_err());
        assert!(check_asset_dir(std::path::Path::new("relative")).is_err());
        let f = d.path().join("f.txt");
        std::fs::write(&f, "x").unwrap();
        assert!(check_asset_dir(&f).is_err());
    }

    #[test]
    fn args_skip_flags_and_resolve_relative_paths() {
        let args = ["--flag", "notes.md", "C:/abs/x.md", ""].map(String::from);
        let out = paths_from_args(args, Some(std::path::Path::new("C:/work")));
        assert_eq!(out.len(), 2);
        assert!(out[0].ends_with("notes.md") && out[0].contains("work"));
        assert_eq!(out[1], "C:/abs/x.md");
    }
}

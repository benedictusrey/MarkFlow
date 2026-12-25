//! What the core runs under: Tauri with the system's webview (feature `window`: Windows and macOS), or nothing at all
//! (feature `headless`: Linux, where Electron draws the window and talks to `markflow-core`, see `headless.rs`).
//! Commands name these types, so they are the same code in both.

#[cfg(all(feature = "window", feature = "headless"))]
compile_error!("choose one: `window` (the default) or `--no-default-features --features headless`");

#[cfg(not(feature = "headless"))]
pub type Rt = tauri::Wry;
/// Tauri's runtime without windows: it runs commands, events and permissions, and draws nothing.
#[cfg(feature = "headless")]
pub type Rt = tauri::test::MockRuntime;

pub type AppHandle = tauri::AppHandle<Rt>;
pub type Window = tauri::Window<Rt>;
pub type WebviewWindow = tauri::WebviewWindow<Rt>;

#[cfg(not(feature = "headless"))]
pub mod dialog {
    pub use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, FilePath};
}

/// The part of `tauri_plugin_dialog` that `commands.rs` uses, shown by the shell.
#[cfg(feature = "headless")]
pub mod dialog {
    use serde_json::{json, Value};
    use std::path::PathBuf;

    pub struct FilePath(PathBuf);
    impl FilePath {
        pub fn into_path(self) -> Result<PathBuf, std::convert::Infallible> {
            Ok(self.0)
        }
    }

    pub trait DialogExt {
        fn dialog(&self) -> Dialog;
    }
    impl DialogExt for super::AppHandle {
        fn dialog(&self) -> Dialog {
            Dialog
        }
    }
    pub struct Dialog;
    impl Dialog {
        pub fn file(&self) -> FileDialogBuilder<super::Rt> {
            FileDialogBuilder { filters: Vec::new(), name: None, dir: None, runtime: std::marker::PhantomData }
        }
    }

    pub struct FileDialogBuilder<R> {
        filters: Vec<Value>,
        name: Option<String>,
        dir: Option<PathBuf>,
        runtime: std::marker::PhantomData<R>,
    }
    impl<R> FileDialogBuilder<R> {
        pub fn add_filter(mut self, name: impl Into<String>, extensions: &[&str]) -> Self {
            self.filters.push(json!({ "name": name.into(), "extensions": extensions }));
            self
        }
        pub fn set_file_name(mut self, name: impl Into<String>) -> Self {
            self.name = Some(name.into());
            self
        }
        pub fn set_directory(mut self, dir: impl Into<PathBuf>) -> Self {
            self.dir = Some(dir.into());
            self
        }
        fn show(self, what: &str) -> Option<Vec<FilePath>> {
            let args = json!({ "dialog": what, "filters": self.filters, "name": self.name, "dir": self.dir });
            let picked: Vec<PathBuf> = serde_json::from_value(crate::headless::ask("dialog", args)?).ok()?;
            (!picked.is_empty()).then(|| picked.into_iter().map(FilePath).collect())
        }
        pub fn blocking_pick_file(self) -> Option<FilePath> {
            self.show("file")?.into_iter().next()
        }
        pub fn blocking_pick_files(self) -> Option<Vec<FilePath>> {
            self.show("files")
        }
        pub fn blocking_pick_folder(self) -> Option<FilePath> {
            self.show("folder")?.into_iter().next()
        }
        pub fn blocking_save_file(self) -> Option<FilePath> {
            self.show("save")?.into_iter().next()
        }
    }
}

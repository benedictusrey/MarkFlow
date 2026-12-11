pub mod ai;
pub mod commands;
pub mod doc;
pub mod error;
pub mod platform;
pub mod render;
pub mod settings;
pub mod suggest;
pub mod workspace;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Registered first: a second launch hands its file arguments to the running window and exits.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            use tauri::{Emitter, Manager};
            let paths = commands::paths_from_args(argv.into_iter().skip(1), Some(std::path::Path::new(&cwd)));
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            let _ = app.emit("app://open-paths", paths);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .setup(|app| {
            use tauri::Manager;
            let dir = app.path().config_dir()?.join("MarkFlow");
            app.manage(doc::recent::RecentState { dir: dir.clone(), lock: std::sync::Mutex::new(()) });
            app.manage(settings::SettingsState { dir, lock: std::sync::Mutex::new(()) });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            settings::settings_get,
            settings::settings_set,
            doc::io::doc_open,
            doc::io::doc_save,
            doc::recent::recent_list,
            doc::recent::recent_add,
            doc::recent::recent_pin,
            doc::recent::recent_remove,
            commands::dialog_open,
            commands::dialog_save,
            commands::startup_paths
        ])
        .run(tauri::generate_context!())
        .expect("error while running MarkFlow");
}

#[cfg(test)]
mod tests {
    #[test]
    fn crate_builds() {
        assert_eq!(env!("CARGO_PKG_NAME"), "markflow");
    }
}

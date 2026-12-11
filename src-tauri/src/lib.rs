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
        .setup(|app| {
            use tauri::Manager;
            let dir = app.path().config_dir()?.join("MarkFlow");
            app.manage(settings::SettingsState { dir, lock: std::sync::Mutex::new(()) });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            settings::settings_get,
            settings::settings_set,
            doc::io::doc_open,
            doc::io::doc_save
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

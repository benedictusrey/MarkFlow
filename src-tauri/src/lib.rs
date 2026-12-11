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

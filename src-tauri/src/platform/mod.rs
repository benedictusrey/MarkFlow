//! Windows integration: chrome (Mica, Snap), WebView2 memory, Jump List, session end, the app's shell identity.
pub mod chrome;
pub mod webview_mem;
pub mod jumplist;
pub mod session;

/// The app's Windows identity (AppUserModelID). Tauri's NSIS installer stamps the bundle identifier on the Start
/// menu and desktop shortcuts, so the process claims the same one: the taskbar button, the Jump List and a window
/// started from a file association then all belong to one taskbar entry.
pub const APP_USER_MODEL_ID: &str = "app.markflow.desktop";

/// Claim `APP_USER_MODEL_ID` for this process. Release builds only: a debug run must not join the installed
/// app's taskbar entry or Jump List. Must run before the first window is created.
pub fn claim_app_user_model_id() {
    #[cfg(all(windows, not(debug_assertions)))]
    {
        let id: Vec<u16> = APP_USER_MODEL_ID.encode_utf16().chain(std::iter::once(0)).collect();
        // SAFETY: `id` is a NUL-terminated UTF-16 string that outlives the call.
        let hr = unsafe { windows_sys::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID(id.as_ptr()) };
        if hr < 0 {
            eprintln!("markflow: could not set the AppUserModelID ({hr:#x})");
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_app_user_model_id_is_the_bundle_identifier_the_installer_uses() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"].as_str(), Some(super::APP_USER_MODEL_ID));
    }
}

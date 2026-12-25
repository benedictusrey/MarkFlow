//! Window chrome: the Windows build number and the Mica backdrop behind the title bar.

/// First Windows 11 build. Mica and Snap Layouts exist from here on.
pub const WINDOWS_11_BUILD: u32 = 22000;

/// The Windows build number (22621 for 22H2), 0 on other systems.
pub fn windows_build() -> u32 {
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::SystemInformation::OSVERSIONINFOW;
        #[link(name = "ntdll")]
        extern "system" {
            fn RtlGetVersion(info: *mut OSVERSIONINFOW) -> i32;
        }
        // SAFETY: `info` is a zeroed OSVERSIONINFOW with its size field set, as the function requires.
        let mut info: OSVERSIONINFOW = unsafe { std::mem::zeroed() };
        info.dwOSVersionInfoSize = std::mem::size_of::<OSVERSIONINFOW>() as u32;
        if unsafe { RtlGetVersion(&mut info) } == 0 {
            return info.dwBuildNumber;
        }
    }
    0
}

pub fn supports_mica() -> bool {
    windows_build() >= WINDOWS_11_BUILD
}

/// Windows 11 build number, or 0 where there is no Windows 11 (the front end hides what needs it).
#[tauri::command]
pub fn windows_11_build() -> u32 {
    let b = windows_build();
    if b >= WINDOWS_11_BUILD {
        b
    } else {
        0
    }
}

/// Windows setting "Show snap layouts when I hover over a window's maximize button"
/// (`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced\\EnableSnapAssistFlyout`).
/// True when it is on or not set, and everywhere that is not Windows.
pub fn snap_flyout_setting() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
        let key: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced\0".encode_utf16().collect();
        let name: Vec<u16> = "EnableSnapAssistFlyout\0".encode_utf16().collect();
        let mut value: u32 = 1;
        let mut size = std::mem::size_of::<u32>() as u32;
        // SAFETY: both names are NUL-terminated, `value` and `size` are valid for the call.
        let status = unsafe {
            RegGetValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr(), RRF_RT_REG_DWORD, std::ptr::null_mut(), &mut value as *mut u32 as *mut _, &mut size)
        };
        if status == 0 {
            return value != 0;
        }
    }
    true
}

/// Whether Windows wants the Snap Layouts flyout on the maximise button (read each time; the user can change it).
#[tauri::command]
pub fn snap_flyout_enabled() -> bool {
    supports_mica() && snap_flyout_setting()
}

/// Turn the Mica backdrop on or off. Returns whether it is showing: false when asked to turn it off,
/// when the system is not Windows 11, or when the effect could not be applied (the page then stays solid).
#[tauri::command]
pub fn window_mica(window: crate::host::WebviewWindow, enabled: bool) -> bool {
    use tauri::utils::config::WindowEffectsConfig;
    use tauri::window::{Effect, EffectsBuilder};
    if !enabled || !supports_mica() {
        let _ = window.set_effects(None::<WindowEffectsConfig>);
        return false;
    }
    window.set_effects(EffectsBuilder::new().effect(Effect::Mica).build()).is_ok()
}

/// How long the page may take to say it is ready before the window is shown whatever it holds.
pub const REVEAL_AT_LATEST: std::time::Duration = std::time::Duration::from_secs(3);

/// Whether the main window has been handed to the user.
static REVEALED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// True for the first caller only.
fn first_reveal(revealed: &std::sync::atomic::AtomicBool) -> bool {
    !revealed.swap(true, std::sync::atomic::Ordering::SeqCst)
}

/// DWM keeps a cloaked window off the screen although it is shown, so the webview lays out and paints as usual.
#[cfg(windows)]
fn cloak(hwnd: windows_sys::Win32::Foundation::HWND, on: bool) {
    use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CLOAK};
    let value: i32 = on.into();
    // SAFETY: a live top-level window and a 4-byte BOOL, as the attribute requires.
    unsafe { DwmSetWindowAttribute(hwnd, DWMWA_CLOAK as u32, &value as *const i32 as *const _, std::mem::size_of::<i32>() as u32) };
}

/// Show the main window from the start, but cloaked. WebView2 takes 270 ms longer to start in a window that is not
/// visible, and Tauri makes the window and its webview in one step, so the cloak goes on from a hook: at the first
/// `WM_SHOWWINDOW` of an app window made on this thread. Without the hook the window is simply visible while it loads.
#[cfg(windows)]
pub fn show_cloaked(config: &mut tauri::Config) {
    use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::WindowsAndMessaging::{CallNextHookEx, GetClassNameW, SetWindowsHookExW, UnhookWindowsHookEx, CWPSTRUCT, HHOOK, WH_CALLWNDPROC, WM_SHOWWINDOW};
    thread_local!(static HOOK: std::cell::Cell<HHOOK> = const { std::cell::Cell::new(std::ptr::null_mut()) });
    unsafe extern "system" fn on_message(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
        if code >= 0 {
            // SAFETY: for WH_CALLWNDPROC the last parameter points to the message being sent.
            let message = unsafe { &*(l as *const CWPSTRUCT) };
            if message.message == WM_SHOWWINDOW {
                let mut class = [0u16; 32];
                // SAFETY: the buffer and its length match.
                let n = unsafe { GetClassNameW(message.hwnd, class.as_mut_ptr(), class.len() as i32) };
                if String::from_utf16_lossy(&class[..n.max(0) as usize]) == "Tauri Window" {
                    cloak(message.hwnd, true);
                    // SAFETY: the hook this thread set below; taken off once.
                    unsafe { UnhookWindowsHookEx(HOOK.take()) };
                }
            }
        }
        // SAFETY: the parameters are passed on as they came.
        unsafe { CallNextHookEx(std::ptr::null_mut(), code, w, l) }
    }
    if let Some(main) = config.app.windows.iter_mut().find(|w| w.label == "main") {
        main.visible = true;
        // SAFETY: a hook on this thread only, with a procedure in this module.
        HOOK.set(unsafe { SetWindowsHookExW(WH_CALLWNDPROC, Some(on_message), std::ptr::null_mut(), GetCurrentThreadId()) });
    }
}

/// The window stays out of sight (hidden in tauri.conf.json; cloaked on Windows) until the page holds what the user
/// asked for: shown earlier it is a white, then a see-through, then a grey rectangle while the webview starts. A page
/// that never reports in (a broken webview) does not keep the window away: it is shown after `REVEAL_AT_LATEST`.
pub fn prepare_reveal(window: &crate::host::WebviewWindow) {
    let window = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(REVEAL_AT_LATEST);
        reveal(&window);
    });
}

fn reveal(window: &crate::host::WebviewWindow) {
    if !first_reveal(&REVEALED) {
        return;
    }
    #[cfg(windows)]
    if let Ok(h) = window.hwnd() {
        cloak(h.0 as _, false);
    }
    #[cfg(not(windows))]
    let _ = window.show();
    let _ = window.set_focus();
}

/// The page is painted and holds the document: show the window. Later calls (a reloaded page) do nothing.
#[tauri::command]
pub fn window_ready(window: crate::host::WebviewWindow) {
    if window.label() == "main" {
        reveal(&window);
    }
}

/// The app theme's kind for the window backdrop: 0 not set yet (the system's), 1 light, 2 dark.
static BACKDROP: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

fn remember_backdrop(dark: bool) {
    BACKDROP.store(if dark { 2 } else { 1 }, std::sync::atomic::Ordering::SeqCst);
}

/// What the window's backdrop should be, if the app has said.
pub fn wanted_backdrop_dark() -> Option<bool> {
    match BACKDROP.load(std::sync::atomic::Ordering::SeqCst) {
        1 => Some(false),
        2 => Some(true),
        _ => None,
    }
}

/// Mica, the frame and the title bar area follow the app theme's kind through DWM's immersive dark mode attribute
/// on the window itself. Unlike `window.set_theme`, this leaves the webview's `prefers-color-scheme` on the system's
/// value, so "follow the system" keeps working (R119).
#[cfg(windows)]
pub fn apply_backdrop_dark(hwnd: *mut std::ffi::c_void, dark: bool) -> bool {
    use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_USE_IMMERSIVE_DARK_MODE};
    let value: i32 = dark.into();
    // SAFETY: a live top-level window and a 4-byte BOOL, as the attribute requires.
    let hr = unsafe { DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE as u32, &value as *const i32 as *const _, std::mem::size_of::<i32>() as u32) };
    hr >= 0
}

/// Windows changed a setting (the system light or dark among them) and tao has put the window back on the system's
/// kind: put the app theme's kind back.
#[cfg(windows)]
pub fn reapply_backdrop(hwnd: *mut std::ffi::c_void) {
    if let Some(dark) = wanted_backdrop_dark() {
        apply_backdrop_dark(hwnd, dark);
    }
}

/// The app theme is dark (true) or light: the window backdrop follows it. Returns whether it was applied.
#[tauri::command]
pub fn window_backdrop_dark(window: crate::host::WebviewWindow, dark: bool) -> bool {
    remember_backdrop(dark);
    #[cfg(windows)]
    {
        if let Ok(h) = window.hwnd() {
            return apply_backdrop_dark(h.0 as *mut std::ffi::c_void, dark);
        }
    }
    let _ = window;
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_window_is_revealed_once() {
        let revealed = std::sync::atomic::AtomicBool::new(false);
        assert!(first_reveal(&revealed));
        assert!(!first_reveal(&revealed), "the timer after the page, or a reloaded page, must not take the focus again");
    }

    #[test]
    fn the_backdrop_remembers_the_app_theme_kind_for_settings_changes() {
        remember_backdrop(false);
        assert_eq!(wanted_backdrop_dark(), Some(false));
        remember_backdrop(true);
        assert_eq!(wanted_backdrop_dark(), Some(true));
    }

    #[test]
    fn a_build_number_is_reported_on_windows_and_zero_elsewhere() {
        #[cfg(windows)]
        assert!(windows_build() >= 17763, "Windows 10 1809 is the floor, got {}", windows_build());
        #[cfg(not(windows))]
        assert_eq!(windows_build(), 0);
        assert_eq!(windows_11_build() != 0, supports_mica());
    }

    #[test]
    fn the_snap_flyout_setting_reads_without_failing() {
        // On a normal machine the value is on or absent; either way the call must not panic.
        let _ = snap_flyout_setting();
        assert_eq!(snap_flyout_enabled(), supports_mica() && snap_flyout_setting());
    }
}

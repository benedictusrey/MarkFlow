//! Windows session end (shutdown, restart, sign-out). The main window is subclassed so the unsaved
//! documents are written to disk before Windows tears the process down, and the front end can tell
//! that a close request is a shutdown (no "save changes?" dialog) rather than the user closing a tab.
use std::sync::atomic::{AtomicBool, Ordering};

static ENDING: AtomicBool = AtomicBool::new(false);

pub fn is_ending() -> bool {
    ENDING.load(Ordering::SeqCst)
}

#[tauri::command]
pub fn session_ending() -> bool {
    is_ending()
}

#[cfg(windows)]
mod win {
    use super::ENDING;
    use crate::doc::recovery::Recovery;
    use std::ffi::c_void;
    use std::sync::atomic::Ordering;
    use std::sync::OnceLock;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{WM_ENDSESSION, WM_QUERYENDSESSION, WM_SETTINGCHANGE};

    static RECOVERY: OnceLock<Recovery> = OnceLock::new();

    unsafe extern "system" fn subclass(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, _data: usize) -> LRESULT {
        match msg {
            WM_QUERYENDSESSION => {
                ENDING.store(true, Ordering::SeqCst);
                if let Some(r) = RECOVERY.get() {
                    r.flush();
                }
                // TRUE: this app does not block the shutdown.
                return 1;
            }
            WM_ENDSESSION => {
                // wparam is FALSE when another program vetoed the shutdown.
                ENDING.store(wparam != 0, Ordering::SeqCst);
                if wparam != 0 {
                    if let Some(r) = RECOVERY.get() {
                        r.flush();
                    }
                }
                return 0;
            }
            WM_SETTINGCHANGE => {
                // tao answers by setting the window back to the system's light or dark; the app theme's kind wins.
                // SAFETY: as below, then the attribute is set on the same live window.
                let r = unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) };
                crate::platform::chrome::reapply_backdrop(hwnd);
                return r;
            }
            _ => {}
        }
        // SAFETY: forwards the untouched message to the next handler in the subclass chain.
        unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
    }

    /// Subclass `hwnd`. Must run on the thread that created the window.
    pub fn install(hwnd: *mut c_void, recovery: Recovery) {
        let _ = RECOVERY.set(recovery);
        // SAFETY: `hwnd` is the live main window; the callback is a 'static function and the id is private.
        let ok = unsafe { SetWindowSubclass(hwnd, Some(subclass), 0x4d46_5357, 0) };
        if ok == 0 {
            eprintln!("markflow: could not watch for Windows shutdown");
        }
    }
}

#[cfg(windows)]
pub use win::install;

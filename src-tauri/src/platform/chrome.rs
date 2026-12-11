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

/// Turn the Mica backdrop on or off. Returns whether it is showing: false when asked to turn it off,
/// when the system is not Windows 11, or when the effect could not be applied (the page then stays solid).
#[tauri::command]
pub fn window_mica(window: tauri::WebviewWindow, enabled: bool) -> bool {
    use tauri::utils::config::WindowEffectsConfig;
    use tauri::window::{Effect, EffectsBuilder};
    if !enabled || !supports_mica() {
        let _ = window.set_effects(None::<WindowEffectsConfig>);
        return false;
    }
    window.set_effects(EffectsBuilder::new().effect(Effect::Mica).build()).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_build_number_is_reported_on_windows_and_zero_elsewhere() {
        #[cfg(windows)]
        assert!(windows_build() >= 17763, "Windows 10 1809 is the floor, got {}", windows_build());
        #[cfg(not(windows))]
        assert_eq!(windows_build(), 0);
        assert_eq!(windows_11_build() != 0, supports_mica());
    }
}

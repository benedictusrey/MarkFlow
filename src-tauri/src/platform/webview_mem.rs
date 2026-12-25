//! WebView2 memory target (architecture A2, item 5): `MemoryUsageTargetLevel = Low` while the main window is
//! minimised or hidden, back to Normal when it is shown again. Low asks the renderer to trim its working set (caches,
//! decoded images, the JS heap after a GC); it costs a short warm-up when the window comes back.

/// The WebView2 memory usage target (`COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Level {
    Normal,
    Low,
}

/// The level a window wants: Low when the user cannot see it.
pub fn level_for(minimized: bool, visible: bool) -> Level {
    if minimized || !visible {
        Level::Low
    } else {
        Level::Normal
    }
}

/// The level last applied to the webview. Window events repeat (every resize step, focus changes), so only a
/// change of level reaches WebView2.
#[derive(Debug)]
pub struct MemTarget {
    applied: Level,
}

impl Default for MemTarget {
    /// A new webview runs at Normal.
    fn default() -> Self {
        Self { applied: Level::Normal }
    }
}

impl MemTarget {
    /// The window is now minimised or not, visible or not: the level to apply, or None when it is already in place.
    pub fn update(&mut self, minimized: bool, visible: bool) -> Option<Level> {
        let want = level_for(minimized, visible);
        if want == self.applied {
            return None;
        }
        self.applied = want;
        Some(want)
    }

    /// Applying failed (an old WebView2 runtime without `ICoreWebView2_19`): the next event tries again.
    pub fn forget(&mut self, failed: Level) {
        self.applied = match failed {
            Level::Low => Level::Normal,
            Level::Normal => Level::Low,
        };
    }
}

/// The browser arguments of the main window (`additionalBrowserArgs` in tauri.conf.json), which every other
/// webview of the app must repeat.
pub fn main_browser_args(windows: &[tauri::utils::config::WindowConfig]) -> Option<&str> {
    windows.iter().find(|w| w.label == "main").and_then(|w| w.additional_browser_args.as_deref())
}

/// Flags that switch a protection off. None of them may ever be passed to WebView2.
pub const FORBIDDEN_FLAGS: [&str; 8] = [
    "--disable-web-security",
    "--no-sandbox",
    "--disable-site-isolation-trials",
    "--allow-running-insecure-content",
    "--ignore-certificate-errors",
    "--disable-gpu-sandbox",
    "--remote-debugging-port",
    "--user-data-dir",
];

/// What wry passes when no arguments are given: setting `additionalBrowserArgs` replaces them, so ours repeat them.
pub const WRY_DEFAULT_DISABLED: [&str; 3] = ["msWebOOUI", "msPdfOOUI", "msSmartScreenProtection"];

/// Kept in app state for the main window.
#[derive(Default)]
pub struct MemState(pub std::sync::Mutex<MemTarget>);

/// Follow a window event of the main window: minimise and hide go to Low, restore and show back to Normal.
/// Windows reports a minimise or a restore as a resize (to 0 × 0 and back), so that is the event that is watched;
/// the window's own state is read rather than guessed from the size.
pub fn on_window_event(window: &crate::host::Window, event: &tauri::WindowEvent) {
    use tauri::Manager;
    if window.label() != "main" || !matches!(event, tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Focused(_)) {
        return;
    }
    let Some(state) = window.app_handle().try_state::<MemState>() else { return };
    let minimized = window.is_minimized().unwrap_or(false);
    let visible = window.is_visible().unwrap_or(true);
    let change = state.0.lock().unwrap_or_else(|e| e.into_inner()).update(minimized, visible);
    if let (Some(level), Some(webview)) = (change, window.app_handle().get_webview_window("main")) {
        apply(&webview, level);
    }
}

#[cfg(windows)]
fn apply(webview: &crate::host::WebviewWindow, level: Level) {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows::core::Interface;
    let app = webview.app_handle().clone();
    let value = match level {
        Level::Low => COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        Level::Normal => COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    let sent = webview.with_webview(move |pw| {
        // SAFETY: COM calls on the webview's own thread (with_webview runs there) with interfaces it handed out.
        let ok = unsafe { pw.controller().CoreWebView2().and_then(|core| core.cast::<ICoreWebView2_19>()).and_then(|c| c.SetMemoryUsageTargetLevel(value)) };
        if ok.is_err() {
            if let Some(state) = app.try_state::<MemState>() {
                state.0.lock().unwrap_or_else(|e| e.into_inner()).forget(level);
            }
        }
    });
    if sent.is_err() {
        if let Some(state) = webview.app_handle().try_state::<MemState>() {
            state.0.lock().unwrap_or_else(|e| e.into_inner()).forget(level);
        }
    }
}

#[cfg(not(windows))]
fn apply(_webview: &crate::host::WebviewWindow, _level: Level) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn minimised_or_hidden_wants_low_and_shown_wants_normal() {
        assert_eq!(level_for(true, true), Level::Low);
        assert_eq!(level_for(false, false), Level::Low);
        assert_eq!(level_for(true, false), Level::Low);
        assert_eq!(level_for(false, true), Level::Normal);
    }

    #[test]
    fn minimise_then_restore_switches_low_then_normal() {
        let mut m = MemTarget::default();
        assert_eq!(m.update(true, true), Some(Level::Low));
        assert_eq!(m.update(false, true), Some(Level::Normal));
        assert_eq!(m.update(false, false), Some(Level::Low), "hide");
        assert_eq!(m.update(false, true), Some(Level::Normal), "show");
    }

    #[test]
    fn repeated_events_apply_nothing_more() {
        let mut m = MemTarget::default();
        assert_eq!(m.update(false, true), None, "a new webview is already at Normal");
        assert_eq!(m.update(false, true), None, "resizing a shown window");
        assert_eq!(m.update(true, true), Some(Level::Low));
        assert_eq!(m.update(true, true), None, "a second minimised resize");
        assert_eq!(m.update(true, false), None, "minimised and hidden is still Low");
        assert_eq!(m.update(false, true), Some(Level::Normal));
        assert_eq!(m.update(false, true), None);
    }

    #[test]
    fn browser_args_keep_wrys_defaults_and_weaken_nothing() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let main = conf["app"]["windows"].as_array().unwrap().iter().find(|w| w["label"] == "main").unwrap();
        let Some(args) = main["additionalBrowserArgs"].as_str() else { return };
        for bad in FORBIDDEN_FLAGS {
            assert!(!args.contains(bad), "{bad} weakens security");
        }
        let disabled: Vec<&str> = args
            .split_whitespace()
            .filter_map(|a| a.strip_prefix("--disable-features="))
            .flat_map(|v| v.split(','))
            .collect();
        for d in WRY_DEFAULT_DISABLED {
            assert!(disabled.contains(&d), "wry's default --disable-features={d} is lost");
        }
        assert_eq!(args.matches("--disable-features=").count(), 1, "a second --disable-features would override the first");
    }

    /// R139: V8's young generation is capped at 1 MB per semi-space. Left to grow, it stays at its startup size while
    /// the app sits idle and holds about 6 MB the idle budget (A2) does not have; a smaller one costs only more, smaller
    /// scavenges (the typing benchmark is run with it).
    #[test]
    fn the_young_generation_is_capped() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let main = conf["app"]["windows"].as_array().unwrap().iter().find(|w| w["label"] == "main").unwrap();
        let args = main["additionalBrowserArgs"].as_str().expect("browser arguments");
        assert_eq!(args.matches("--js-flags=").count(), 1, "a second --js-flags would override the first");
        assert!(args.split_whitespace().any(|a| a == "--js-flags=--max-semi-space-size=1"));
    }

    #[test]
    fn the_pdf_window_gets_the_main_windows_arguments() {
        let ctx: tauri::utils::config::Config = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let want = ctx.app.windows.iter().find(|w| w.label == "main").unwrap().additional_browser_args.as_deref();
        assert_eq!(main_browser_args(&ctx.app.windows), want);
    }

    #[test]
    fn a_failed_apply_is_tried_again_on_the_next_event() {
        let mut m = MemTarget::default();
        assert_eq!(m.update(true, true), Some(Level::Low));
        m.forget(Level::Low);
        assert_eq!(m.update(true, true), Some(Level::Low));
    }
}

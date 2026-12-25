pub mod ai;
pub mod backstage;
pub mod commands;
pub mod doc;
pub mod error;
pub mod grants;
#[cfg(feature = "headless")]
pub mod headless;
pub mod host;
pub mod i18n;
pub mod platform;
pub mod render;
pub mod settings;
pub mod suggest;
pub mod themes;
pub mod update;
pub mod workspace;

/// Files a second launch asks the running app to open.
pub const OPEN_PATHS_EVENT: &str = "app://open-paths";

/// A second launch hands its arguments (after the program name) to the running app.
pub(crate) fn second_launch(app: &host::AppHandle, args: Vec<String>, cwd: &std::path::Path) {
    use tauri::{Emitter, Manager};
    let paths = commands::paths_from_args(args.iter().cloned(), Some(cwd));
    // A second launch is a Rust-side origin: what it names is granted before the page hears of it (R131).
    grants::grant_paths(app, &paths);
    // A Jump List task (New document, Open…) started a second launch.
    if let Some(task) = platform::jumplist::task_from_args(args) {
        let _ = app.emit(platform::jumplist::TASK_EVENT, task);
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    let _ = app.emit(OPEN_PATHS_EVENT, paths);
}

/// The files the user drops are the only ones `image_import` will copy, and they (a dropped folder with everything
/// below it) are granted before the page is told about the drop (R131).
pub(crate) fn note_dropped(app: &host::AppHandle, paths: &[std::path::PathBuf]) {
    use tauri::Manager;
    if let Some(k) = app.try_state::<doc::image::KnownPaths>() {
        k.note_drop(paths);
    }
    grants::grant_paths(app, paths);
}

/// A page that is loading or reloading has lost its channels: nothing may keep running for it. F1: whatever made it
/// load again, the set the old page pushed last reaches the disk now, before the new page lists what to recover (and
/// pushes a set of its own).
pub(crate) fn page_is_loading(app: &host::AppHandle) {
    use tauri::Manager;
    if let Some(a) = app.try_state::<ai::commands::AiState>() {
        a.cancel_all();
    }
    flush_recovery(app);
}

pub(crate) fn flush_recovery(app: &host::AppHandle) {
    use tauri::Manager;
    if let Some(r) = app.try_state::<doc::recovery::Recovery>() {
        r.flush();
    }
}

#[cfg(feature = "window")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    platform::claim_app_user_model_id();
    let builder = tauri::Builder::default()
        // Registered first: a second launch hands its file arguments to the running window and exits.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            second_launch(app, argv_tasks(&argv), std::path::Path::new(&cwd));
        }));
    // Remembers the window's size and place in the real config folder. Debug and test runs that isolate their data
    // skip it; the RAM measurement build keeps it, in its own data folder, so it measures the shipped start-up.
    let builder = match window_state_file(test_base(), full_start_when_isolated()) {
        Some(file) => builder.plugin(tauri_plugin_window_state::Builder::default().with_filename(file).with_state_flags(window_state_flags()).with_denylist(&[render::export_pdf::PDF_WINDOW]).build()),
        None => builder,
    };
    // The updater exists only in a build configured with the user's public key and endpoint (R136, README).
    #[allow(unused_mut)]
    let mut context = tauri::generate_context!();
    #[cfg(windows)]
    platform::chrome::show_cloaked(context.config_mut());
    let updates = update::configured(&context.config().plugins);
    let builder = if updates { builder.plugin(tauri_plugin_updater::Builder::new().build()) } else { builder };
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // Text and HTML (the capability grants read-text, write-text and write-html): Paste as plain text, Table from
        // clipboard, Copy as HTML, Copy as rich text.
        .plugin(tauri_plugin_clipboard_manager::init())
        // Only the Snap Layouts helper is used (the title bar and its buttons are drawn by the app).
        .plugin(tauri_plugin_decorum::init())
        .setup(move |app| {
            use tauri::Manager;
            let recovery = manage_state(app, updates)?;
            if let Some(w) = app.get_webview_window("main") {
                platform::chrome::prepare_reveal(&w);
            }
            #[cfg(windows)]
            if let Some(w) = app.get_webview_window("main") {
                if let Ok(hwnd) = w.hwnd() {
                    platform::session::install(hwnd.0 as *mut std::ffi::c_void, recovery);
                }
            }
            #[cfg(not(windows))]
            let _ = recovery;
            Ok(())
        })
        .on_page_load(|webview, payload| {
            // Only the app's own window counts (the hidden PDF export window loads pages too).
            if webview.label() == "main" && matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                use tauri::Manager;
                page_is_loading(webview.app_handle());
            }
        })
        .on_window_event(|window, event| {
            platform::webview_mem::on_window_event(window, event);
            if matches!(event, tauri::WindowEvent::Destroyed) && window.label() == "main" {
                use tauri::Manager;
                if let Some(a) = window.app_handle().try_state::<ai::commands::AiState>() {
                    a.cancel_all();
                }
            }
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                use tauri::Manager;
                note_dropped(window.app_handle(), paths);
            }
        })
        .invoke_handler(command_handler())
        .build(context)
        .expect("error while building MarkFlow")
        .run(|app, event| {
            // Exit with unsaved work still pending: write it before the process goes.
            if matches!(event, tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit) {
                flush_recovery(app);
            }
        });
}

/// What the commands work with. Both the windowed and the headless app start with it.
fn manage_state(app: &mut tauri::App<host::Rt>, updates: bool) -> Result<doc::recovery::Recovery, Box<dyn std::error::Error>> {
    use tauri::Manager;
    use tauri::Emitter;
    app.manage(update::UpdateState::new(updates));
    let dir = config_dir(app.handle())?;
    app.manage(doc::recent::RecentState { dir: dir.clone(), lock: std::sync::Mutex::new(()) });
    app.manage(platform::webview_mem::MemState::default());
    platform::jumplist::refresh(dir.clone());
    app.manage(doc::image::KnownPaths::default());
    app.manage(grants::Grants::default());
    app.manage(workspace::Workspace::default());
    app.manage(ai::commands::AiState::new(std::sync::Arc::new(ai::keystore::OsKeyStore)));
    app.manage(render::export_html::LastExport::default());
    app.manage(settings::SettingsState { dir, lock: std::sync::Mutex::new(()), generation: Default::default() });

    // A PDF export cut short by a crash leaves its page (the document's text) in the cache: remove it.
    if let Ok(cache) = cache_dir(app.handle()) {
        render::export_pdf::sweep_stale(&cache, std::process::id());
    }
    let data = data_dir(app.handle())?;
    app.manage(backstage::TemplatesState { dir: data.join("templates") });
    app.manage(themes::ThemesState { dir: data.join("themes"), lock: std::sync::Mutex::new(()) });
    let handle = app.handle().clone();
    app.manage(doc::watch::Watcher::new(
        std::time::Duration::from_millis(200),
        std::sync::Arc::new(move |change| {
            let _ = handle.emit(doc::watch::CHANGED_EVENT, change);
        }),
    ));
    app.manage(doc::history::History::new(data.join("history")));
    app.manage(suggest::ignores::IgnoreStore::new(suggest::ignores::folder_in(&data)));
    app.manage(suggest::Checker::new(suggest::spell::SpellService::new(suggest::spell::platform_backend(), Some(data.join("spelling").join("dictionary.txt")))));
    let recovery = doc::recovery::Recovery::new(data.join("recovery"), doc::recovery::IDLE_WRITE);
    app.manage(recovery.clone());
    flush_recovery_on_panic(recovery.clone());
    Ok(recovery)
}

/// Every command the page may call.
fn command_handler() -> impl Fn(tauri::ipc::Invoke<host::Rt>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        settings::settings_get,
        settings::settings_set,
        settings::settings_path,
        settings::settings_issues,
        ai::commands::ai_presets,
        ai::commands::ai_profiles_list,
        ai::commands::ai_profile_save,
        ai::commands::ai_profile_delete,
        ai::commands::ai_key_clear,
        ai::commands::ai_test,
        ai::commands::ai_models,
        ai::commands::ai_run,
        ai::commands::ai_cancel,
        suggest::ignores::suggest_ignores_get,
        suggest::ignores::suggest_ignores_set,
        suggest::suggest_check,
        suggest::suggest_spell_languages,
        suggest::suggest_spell_add,
        suggest::suggest_cache_stats,
        backstage::doc_info,
        backstage::templates_list,
        backstage::templates_open_folder,
        backstage::about_info,
        update::update_status,
        update::update_check,
        update::update_install,
        themes::themes_list,
        themes::themes_save,
        themes::themes_delete,
        themes::themes_import_pick,
        themes::themes_export,
        doc::io::doc_open,
        doc::io::doc_reopen,
        doc::io::doc_save,
        doc::recent::recent_list,
        doc::recent::recent_add,
        doc::recent::recent_pin,
        doc::recent::recent_remove,
        commands::dialog_open,
        commands::dialog_save,
        commands::startup_paths,
        platform::jumplist::startup_task,
        doc::watch::watch_set,
        workspace::index::workspace_open,
        workspace::index::workspace_close,
        workspace::index::workspace_list,
        workspace::index::workspace_index,
        workspace::index::workspace_headings,
        workspace::complete::complete_paths,
        workspace::complete::complete_front_matter_keys,
        workspace::search::workspace_search,
        workspace::ops::workspace_create,
        workspace::ops::workspace_rename,
        workspace::ops::workspace_delete,
        workspace::ops::workspace_move,
        workspace::ops::workspace_duplicate,
        doc::session::session_get,
        doc::session::session_set,
        doc::recovery::recovery_push,
        doc::recovery::recovery_flush,
        doc::recovery::recovery_list,
        doc::recovery::recovery_clear,
        doc::history::history_list,
        doc::history::history_read,
        doc::history::diff_lines,
        doc::image::image_save,
        doc::image::image_import,
        doc::image::clipboard_image_save,
        doc::image::local_exists,
        doc::image::local_open,
        render::html_to_md::html_to_markdown,
        render::markdown::render_markdown,
        render::export_html::export_html,
        render::export_html::export_reveal,
        render::export_pdf::export_pdf,
        render::export_docx::export_docx,
        render::import_docx::docx_open,
        commands::open_external,
        commands::path_reveal,
        platform::session::session_ending,
        platform::chrome::windows_11_build,
        platform::chrome::snap_flyout_enabled,
        platform::chrome::window_mica,
        platform::chrome::window_ready,
        platform::chrome::window_backdrop_dark
    ]
}

/// R101: release builds keep `panic = "abort"` (size; see DESIGN.md). A panic still runs this hook before the
/// process goes, so the unsaved documents last pushed to recovery reach the disk and come back on the next start.
fn flush_recovery_on_panic(recovery: doc::recovery::Recovery) {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        recovery.try_flush();
        previous(info);
    }));
}

/// The arguments of a second launch after the program name.
#[cfg(feature = "window")]
fn argv_tasks(argv: &[String]) -> Vec<String> {
    argv.iter().skip(1).cloned().collect()
}

/// Where debug builds keep everything when `MARKFLOW_DATA_DIR` is set (tests never touch real data); release builds
/// ignore it. The `isolated-data` feature keeps it in a release build too: `npm run ram` measures such a build, so the
/// measurement never writes the user's real recent list or Jump List. Shipped builds are built without the feature.
pub(crate) fn test_base() -> Option<std::path::PathBuf> {
    #[cfg(any(debug_assertions, feature = "isolated-data"))]
    {
        base_from(std::env::var_os("MARKFLOW_DATA_DIR"))
    }
    #[cfg(not(any(debug_assertions, feature = "isolated-data")))]
    {
        None
    }
}

/// Window state is remembered unless the run keeps its data somewhere else (tests).
/// The file the window-state plugin keeps, relative to the config folder or (an isolated run that takes the full
/// start-up) absolute inside its data folder; `None` when the plugin is left out.
#[cfg_attr(feature = "headless", allow(dead_code))]
fn window_state_file(isolated: Option<std::path::PathBuf>, full_start: bool) -> Option<String> {
    const FILE: &str = ".window-state.json";
    match isolated {
        None => Some(FILE.into()),
        Some(base) if full_start => Some(base.join(FILE).to_string_lossy().into_owned()),
        Some(_) => None,
    }
}

/// What the plugin remembers of the window: everything but whether it is visible, which is the page's to say
/// (`platform::chrome::prepare_reveal`); restoring it would show the window before anything is painted.
#[cfg(feature = "window")]
fn window_state_flags() -> tauri_plugin_window_state::StateFlags {
    use tauri_plugin_window_state::StateFlags;
    StateFlags::all() & !StateFlags::VISIBLE
}

/// Whether a run that keeps its data in `MARKFLOW_DATA_DIR` still does all of the shipped start-up work (Jump List,
/// window state) against that folder: the release build made for `npm run ram` (`isolated-data`), so the RAM budgets
/// are measured on the start-up users get (R139). Debug and e2e runs skip that work.
pub(crate) fn full_start_when_isolated() -> bool {
    cfg!(all(feature = "isolated-data", not(debug_assertions)))
}

#[cfg_attr(not(any(debug_assertions, feature = "isolated-data")), allow(dead_code))]
fn base_from(var: Option<std::ffi::OsString>) -> Option<std::path::PathBuf> {
    var.filter(|v| !v.is_empty()).map(|v| std::path::PathBuf::from(v).join("MarkFlow"))
}

/// `<app local data>/MarkFlow`: history and recovery.
fn data_dir(app: &crate::host::AppHandle) -> tauri::Result<std::path::PathBuf> {
    use tauri::Manager;
    if let Some(base) = test_base() {
        return Ok(base);
    }
    Ok(app.path().app_local_data_dir()?.join("MarkFlow"))
}

/// `<app cache>/MarkFlow`: temporary files (the page a PDF export prints).
pub fn cache_dir(app: &crate::host::AppHandle) -> tauri::Result<std::path::PathBuf> {
    use tauri::Manager;
    if let Some(base) = test_base() {
        return Ok(base.join("cache"));
    }
    Ok(app.path().app_cache_dir()?.join("MarkFlow"))
}

/// `<app config>/MarkFlow`: settings and recent files.
fn config_dir(app: &crate::host::AppHandle) -> tauri::Result<std::path::PathBuf> {
    use tauri::Manager;
    if let Some(base) = test_base() {
        return Ok(base);
    }
    Ok(app.path().config_dir()?.join("MarkFlow"))
}

#[cfg(test)]
mod tests {
    #[test]
    fn crate_builds() {
        assert_eq!(env!("CARGO_PKG_NAME"), "markflow");
    }

    /// The webview's content security policy: scripts only from the app, no eval, no remote script or connect
    /// sources (AI and update requests go from Rust), no plugins, frames, workers or base/form redirection.
    #[test]
    fn the_csp_allows_no_eval_and_no_remote_scripts_or_connections() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = conf["app"]["security"]["csp"].as_str().expect("a CSP string");
        assert!(conf["app"]["security"]["devCsp"].is_null(), "no looser dev policy");
        let directive = |name: &str| -> Vec<String> {
            csp.split(';')
                .map(str::trim)
                .find_map(|d| d.strip_prefix(name).filter(|r| r.is_empty() || r.starts_with(' ')).map(|r| r.split_whitespace().map(String::from).collect()))
                .unwrap_or_else(|| panic!("{name} is missing"))
        };
        assert!(!csp.contains("unsafe-eval") && !csp.contains("wasm-unsafe-eval"));
        assert_eq!(directive("default-src"), ["'self'"]);
        assert_eq!(directive("script-src"), ["'self'"]);
        assert_eq!(directive("connect-src"), ["ipc:", "http://ipc.localhost"]);
        for none in ["object-src", "base-uri", "form-action", "frame-src", "worker-src"] {
            assert_eq!(directive(none), ["'none'"], "{none}");
        }
        assert!(conf["app"]["security"]["assetProtocol"]["scope"].as_array().is_some_and(|s| s.is_empty()), "the asset scope is fed only from grants");
    }

    /// F1: WebView2's browser accelerator keys stay off on the main window. With them on, F5 / Ctrl+R reload the page
    /// (every open document is dropped), Ctrl+P prints the app chrome and Ctrl+F opens the browser's find bar.
    #[test]
    fn browser_accelerator_keys_are_off_on_the_main_window() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let windows = conf["app"]["windows"].as_array().expect("windows");
        let main = windows.iter().find(|w| w["label"] == "main").expect("the main window");
        assert_eq!(main["browserAcceleratorKeys"], serde_json::json!(false), "F5, Ctrl+R, Ctrl+P and Ctrl+F must not reach the browser");
    }

    /// The window is made out of sight and shown once its page is painted: visible from the start it was white, then
    /// see-through, then grey for half a second.
    #[cfg(feature = "window")]
    #[test]
    fn the_main_window_starts_hidden_and_nothing_else_shows_it() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["app"]["windows"][0]["visible"], serde_json::json!(false));
        assert!(!super::window_state_flags().contains(tauri_plugin_window_state::StateFlags::VISIBLE));
        assert!(super::window_state_flags().contains(tauri_plugin_window_state::StateFlags::SIZE | tauri_plugin_window_state::StateFlags::MAXIMIZED));
    }

    /// F7: the release is 1.1.0 everywhere About, the installer name and the updater read it.
    #[test]
    fn the_version_is_the_same_everywhere() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let pkg: serde_json::Value = serde_json::from_str(include_str!("../../package.json")).unwrap();
        assert_eq!(env!("CARGO_PKG_VERSION"), "1.1.0");
        assert_eq!(conf["version"], "1.1.0");
        assert_eq!(pkg["version"], "1.1.0");
    }

    /// F1 / T24b M2: a Jump List task is handed out once; a page reload must not run it again.
    #[test]
    fn the_startup_task_is_taken_once() {
        let taken = std::sync::atomic::AtomicBool::new(false);
        let args = || vec!["--new".to_string()];
        assert_eq!(super::platform::jumplist::take_task_once(&taken, args()), Some(super::platform::jumplist::Task::New));
        assert_eq!(super::platform::jumplist::take_task_once(&taken, args()), None, "a reloaded page gets nothing");
    }

    /// The release bundle (task 24c): one NSIS installer, per user, with the Markdown file associations; `.txt` is not
    /// associated (only offered in "Open with" by the installer hook); WebView2 comes through the small download
    /// bootstrapper, not an embedded runtime that would blow the 8 MB installer budget (A2).
    #[test]
    fn the_bundle_is_one_nsis_installer_with_the_markdown_associations() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let bundle = &conf["bundle"];
        assert_eq!(bundle["targets"], serde_json::json!(["nsis"]));
        let assoc = bundle["fileAssociations"].as_array().expect("file associations");
        let exts: Vec<&str> = assoc.iter().flat_map(|a| a["ext"].as_array().unwrap()).filter_map(|e| e.as_str()).collect();
        assert_eq!(exts, ["md", "markdown", "mdown", "mkd"]);
        assert!(!exts.contains(&"txt"), ".txt stays the user's choice");
        assert_eq!(bundle["windows"]["webviewInstallMode"]["type"], "downloadBootstrapper");
        assert_eq!(bundle["windows"]["nsis"]["installMode"], "currentUser");
        let hooks = bundle["windows"]["nsis"]["installerHooks"].as_str().expect("installer hooks");
        let nsh = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(hooks)).unwrap();
        assert!(nsh.contains(r#"Software\Classes\.txt\OpenWithProgids"#) && nsh.contains("MarkFlow.Markdown"));
        assert!(nsh.contains("DeleteRegValue"), "the uninstaller takes the Open with entry away again");
        assert_eq!(assoc[0]["name"], "MarkFlow.Markdown");
    }

    #[test]
    #[cfg(windows)]
    fn window_state_is_skipped_for_isolated_runs_unless_they_take_the_full_start() {
        let base = std::path::PathBuf::from("C:\\scratch\\MarkFlow");
        assert_eq!(super::window_state_file(None, false).as_deref(), Some(".window-state.json"));
        assert_eq!(super::window_state_file(Some(base.clone()), false), None);
        // The RAM build keeps the plugin, writing into its own data folder (absolute: joined onto the config folder
        // it replaces it, so the user's real window state is never touched).
        let file = super::window_state_file(Some(base.clone()), true).unwrap();
        assert!(std::path::Path::new(&file).is_absolute() && file.starts_with("C:\\scratch\\MarkFlow"));
        assert_eq!(std::path::Path::new("C:\\Users\\x\\AppData").join(&file), base.join(".window-state.json"));
        // Debug and test builds never take the full start-up when isolated.
        assert_eq!(super::full_start_when_isolated(), cfg!(all(feature = "isolated-data", not(debug_assertions))));
        assert!(!super::full_start_when_isolated() || !cfg!(debug_assertions));
    }

    #[test]
    fn base_dir_follows_the_variable() {
        assert_eq!(super::base_from(Some("C:\\t".into())), Some(std::path::PathBuf::from("C:\\t").join("MarkFlow")));
        assert_eq!(super::base_from(None), None);
        assert_eq!(super::base_from(Some("".into())), None);
    }

    #[cfg(debug_assertions)]
    #[test]
    fn debug_builds_use_the_variable_for_settings_too() {
        std::env::set_var("MARKFLOW_DATA_DIR", "C:\\iso");
        assert_eq!(super::test_base(), Some(std::path::PathBuf::from("C:\\iso").join("MarkFlow")));
        std::env::remove_var("MARKFLOW_DATA_DIR");
    }
}

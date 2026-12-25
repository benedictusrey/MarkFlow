//! PDF export (R134): the export page is written to a temporary file in the app's cache, loaded in a hidden webview
//! window and printed with WebView2's `ICoreWebView2_7::PrintToPdf`. The window is never shown and is closed every
//! time, with the temporary files, whatever happens; the whole job gives up after 30 seconds. The PDF's Title comes
//! from the page's `<title>`. The file is then written where the user said, atomically.
use super::export_html::{build_document, ExportInput, ExportOpts, ExportResult};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// The hidden window's label. One PDF export runs at a time (see `PDF_LOCK`), so one label does.
pub const PDF_WINDOW: &str = "mf-pdf-export";
pub const TIMEOUT: Duration = Duration::from_secs(30);

static PDF_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Page width, height and margin, in inches, for WebView2's print settings.
pub fn print_inches(opts: &ExportOpts) -> (f64, f64, f64) {
    let (w, h) = opts.page_size.inches();
    (w, h, opts.margins.mm() / 25.4)
}

/// A file name in the cache folder no other export uses.
fn temp_name(ext: &str) -> String {
    static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("export-{}-{t}-{n}.{ext}", std::process::id())
}

/// Delete the `export-*.html` and `export-*.pdf` files a PDF export left in `cache` when the app stopped in the
/// middle of one (they hold the document's text). Files named for process `pid` (this one) are left alone. Only
/// plain files directly in `cache` are touched. Returns how many were removed.
pub fn sweep_stale(cache: &Path, pid: u32) -> usize {
    let Ok(entries) = std::fs::read_dir(cache) else { return 0 };
    let mut removed = 0;
    for e in entries.flatten() {
        if !e.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        let name = e.file_name().to_string_lossy().to_lowercase();
        let Some(rest) = name.strip_prefix("export-") else { continue };
        if !(rest.ends_with(".html") || rest.ends_with(".pdf")) {
            continue;
        }
        // `export-<pid>-<nanos>-<n>.<ext>`, as `temp_name` writes them.
        let Some(owner) = rest.split('-').next().and_then(|p| p.parse::<u32>().ok()) else { continue };
        if owner != pid && std::fs::remove_file(e.path()).is_ok() {
            removed += 1;
        }
    }
    removed
}

/// Closes the window and deletes the temporary files when the job ends, however it ends.
struct Cleanup {
    app: crate::host::AppHandle,
    files: Vec<PathBuf>,
}

impl Drop for Cleanup {
    fn drop(&mut self) {
        use tauri::Manager;
        // Found by its label: a job cut short by the timeout may not have had the window handed back yet.
        if let Some(w) = self.app.get_webview_window(PDF_WINDOW) {
            let _ = w.destroy();
        }
        for f in &self.files {
            let _ = std::fs::remove_file(f);
        }
    }
}

/// Print `html` to PDF bytes in a hidden webview.
pub async fn print_to_pdf(app: &crate::host::AppHandle, html: &str, title: &str, opts: &ExportOpts) -> Result<Vec<u8>, String> {
    let _one = PDF_LOCK.lock().await;
    let cache = crate::cache_dir(app).map_err(|_| "io".to_string())?;
    std::fs::create_dir_all(&cache).map_err(|_| "io".to_string())?;
    let page = cache.join(temp_name("html"));
    let pdf = cache.join(temp_name("pdf"));
    let cleanup = Cleanup { app: app.clone(), files: vec![page.clone(), pdf.clone()] };
    std::fs::write(&page, html).map_err(|_| "io".to_string())?;
    let job = async {
        #[cfg(not(feature = "headless"))]
        {
            let window = open_hidden(app, &page).await?;
            print(&window, &pdf, title, opts).await?;
        }
        #[cfg(feature = "headless")]
        print_in_shell(&page, &pdf, title, opts).await?;
        std::fs::read(&pdf).map_err(|_| "pdf-failed".to_string())
    };
    let out = tokio::time::timeout(TIMEOUT, job).await.map_err(|_| "pdf-timeout".to_string())?;
    drop(cleanup);
    out
}

/// Electron loads `page` in a hidden window of its own and writes `pdf`.
#[cfg(feature = "headless")]
async fn print_in_shell(page: &Path, pdf: &Path, title: &str, opts: &ExportOpts) -> Result<(), String> {
    let (width, height, margin) = print_inches(opts);
    let args = serde_json::json!({ "page": page, "pdf": pdf, "title": title, "width": width, "height": height, "margin": margin, "headerFooter": opts.header_footer });
    let done = tauri::async_runtime::spawn_blocking(move || crate::headless::ask("pdf", args)).await;
    matches!(done, Ok(Some(serde_json::Value::Bool(true)))).then_some(()).ok_or_else(|| "pdf-failed".into())
}

/// The hidden window with `page` loaded in it.
#[cfg(not(feature = "headless"))]
async fn open_hidden(app: &crate::host::AppHandle, page: &Path) -> Result<crate::host::WebviewWindow, String> {
    use tauri::{webview::PageLoadEvent, Manager, WebviewUrl, WebviewWindowBuilder};
    // A window left over from a job that timed out is closed first.
    if let Some(old) = app.get_webview_window(PDF_WINDOW) {
        let _ = old.destroy();
    }
    let url = url::Url::from_file_path(page).map_err(|_| "io".to_string())?;
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    let tx = std::sync::Mutex::new(Some(tx));
    let mut builder = WebviewWindowBuilder::new(app, PDF_WINDOW, WebviewUrl::External(url));
    // Webviews sharing a data folder must share their browser arguments, or WebView2 refuses the second one.
    if let Some(args) = crate::platform::webview_mem::main_browser_args(&app.config().app.windows) {
        builder = builder.additional_browser_args(args);
    }
    let window = builder
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .title("MarkFlow PDF")
        .on_page_load(move |_, payload| {
            if matches!(payload.event(), PageLoadEvent::Finished) {
                if let Some(tx) = tx.lock().unwrap_or_else(|e| e.into_inner()).take() {
                    let _ = tx.send(());
                }
            }
        })
        .build()
        .map_err(|_| "pdf-failed".to_string())?;
    if rx.await.is_err() {
        let _ = window.destroy();
        return Err("pdf-failed".into());
    }
    Ok(window)
}

#[cfg(windows)]
async fn print(window: &crate::host::WebviewWindow, pdf: &Path, title: &str, opts: &ExportOpts) -> Result<(), String> {
    use std::sync::{Arc, Mutex};
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT};
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    type Done = Arc<Mutex<Option<tokio::sync::oneshot::Sender<Result<(), String>>>>>;
    let (tx, rx) = tokio::sync::oneshot::channel();
    let done: Done = Arc::new(Mutex::new(Some(tx)));
    let finish = |done: &Done, r: Result<(), String>| {
        if let Some(tx) = done.lock().unwrap_or_else(|e| e.into_inner()).take() {
            let _ = tx.send(r);
        }
    };
    let (w, h, m) = print_inches(opts);
    let path = HSTRING::from(pdf.as_os_str());
    let title = HSTRING::from(title);
    let header_footer = opts.header_footer;
    let d = done.clone();
    window
        .with_webview(move |pw| {
            let start = || -> windows::core::Result<()> {
                // SAFETY: COM calls on the webview's own thread (with_webview runs there) with interfaces it handed out.
                unsafe {
                    let core = pw.controller().CoreWebView2()?;
                    let core7: ICoreWebView2_7 = core.cast()?;
                    let env6: ICoreWebView2Environment6 = pw.environment().cast()?;
                    let settings = env6.CreatePrintSettings()?;
                    settings.SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT)?;
                    settings.SetPageWidth(w)?;
                    settings.SetPageHeight(h)?;
                    settings.SetMarginTop(m)?;
                    settings.SetMarginBottom(m)?;
                    settings.SetMarginLeft(m)?;
                    settings.SetMarginRight(m)?;
                    settings.SetShouldPrintBackgrounds(true)?;
                    settings.SetShouldPrintHeaderAndFooter(header_footer)?;
                    settings.SetHeaderTitle(&title)?;
                    // The footer would otherwise show the temporary file's address.
                    settings.SetFooterUri(&HSTRING::new())?;
                    let d2 = d.clone();
                    let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr, ok| {
                        finish(&d2, if hr.is_ok() && ok { Ok(()) } else { Err("pdf-failed".into()) });
                        Ok(())
                    }));
                    core7.PrintToPdf(&path, &settings, &handler)
                }
            };
            if start().is_err() {
                finish(&d, Err("pdf-failed".into()));
            }
        })
        .map_err(|_| "pdf-failed".to_string())?;
    rx.await.map_err(|_| "pdf-failed".to_string())?
}

#[cfg(all(not(windows), not(feature = "headless")))]
async fn print(_window: &crate::host::WebviewWindow, _pdf: &Path, _title: &str, _opts: &ExportOpts) -> Result<(), String> {
    Err("pdf-unsupported".into())
}

#[tauri::command]
pub async fn export_pdf(app: crate::host::AppHandle, input: ExportInput, opts: Option<ExportOpts>) -> Result<ExportResult, String> {
    super::export_html::check_doc_path(&app, input.doc_path.as_deref())?;
    let opts = opts.unwrap_or_default();
    let html = build_document(&input, &opts, true)?;
    let title = super::export_html::clean_title(&input.title);
    // The dialog first: a cancelled dialog never opens the hidden window.
    let Some(path) = super::export_html::pick_target(&app, input.doc_path.as_deref(), &title, "pdf").await? else { return Ok(ExportResult::Cancelled) };
    let bytes = print_to_pdf(&app, &html, &title, &opts).await?;
    if !bytes.starts_with(b"%PDF") {
        return Err("pdf-failed".into());
    }
    super::export_html::write_target(&app, path, bytes).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::render::export_html::{Margins, PageSize};

    #[test]
    fn the_startup_sweep_removes_only_stale_export_temp_files() {
        let d = tempfile::tempdir().unwrap();
        let c = d.path();
        let stale = ["export-1234-99-0.html", "export-1234-99-1.pdf", "EXPORT-7-1-2.HTML"];
        let kept = ["export-42-5-0.html", "notes.html", "export-1-2-3.txt", "myexport-1-2.html", "export.html.bak"];
        for n in stale.iter().chain(kept.iter()) {
            std::fs::write(c.join(n), "doc text").unwrap();
        }
        std::fs::create_dir(c.join("export-9-9-9.html")).unwrap();
        std::fs::create_dir(c.join("sub")).unwrap();
        std::fs::write(c.join("sub").join("export-1-1-1.html"), "x").unwrap();
        assert_eq!(sweep_stale(c, 42), stale.len());
        for n in stale {
            assert!(!c.join(n).exists(), "{n} should be gone");
        }
        for n in kept {
            assert!(c.join(n).exists(), "{n} should stay");
        }
        assert!(c.join("export-9-9-9.html").is_dir() && c.join("sub").join("export-1-1-1.html").exists());
        // A missing cache folder is nothing to do.
        assert_eq!(sweep_stale(&c.join("missing"), 42), 0);
    }

    #[test]
    fn page_sizes_and_margins_in_inches() {
        let (w, h, m) = print_inches(&ExportOpts { page_size: PageSize::Letter, margins: Margins::Narrow, ..Default::default() });
        assert_eq!((w, h), (8.5, 11.0));
        assert!((m - 0.5).abs() < 1e-9);
        let (w, h, _) = print_inches(&ExportOpts::default());
        assert!((w - 8.2677).abs() < 1e-3 && (h - 11.6929).abs() < 1e-3);
    }

    #[test]
    fn temp_names_differ() {
        assert_ne!(temp_name("pdf"), temp_name("pdf"));
        assert!(temp_name("html").ends_with(".html"));
    }
}

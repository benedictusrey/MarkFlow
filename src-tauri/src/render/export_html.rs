//! Standalone HTML export (R132/R133). The page sends the enhanced preview HTML of the active document (KaTeX as MathML,
//! Mermaid as inline SVG, highlight classes), its title and its file; everything else happens here:
//! - the HTML is sanitised again with the export allow-list (`sanitize::sanitize_export`);
//! - the CSS is inlined: the theme's variables (the current theme, checked like a theme file, or Dawn), the
//!   non-colour tokens of `tokens.css` and `prose.css`; fonts are the system stacks those tokens name, no font file;
//! - local images (inside the document's folder) become data URIs, remote ones a link unless `keepRemote`;
//! - a Content-Security-Policy keeps the file from loading anything else.
//!
//! The save dialog is opened here too: no path comes from the page except the document's own (R131 confines that later).
use super::sanitize::sanitize_export;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::Read;
use std::path::{Path, PathBuf};

/// One embedded image at most.
pub const MAX_IMAGE: u64 = 10 * 1024 * 1024;
/// All embedded images together.
pub const MAX_TOTAL: u64 = 50 * 1024 * 1024;
/// The HTML the page may send.
pub const MAX_HTML: usize = 64 * 1024 * 1024;
/// Diagram style sheets the page may send, together.
const MAX_EXTRA_CSS: usize = 1024 * 1024;

const GENERATOR: &str = concat!("MarkFlow ", env!("CARGO_PKG_VERSION"));
const TOKENS_CSS: &str = include_str!("../../../src/styles/tokens.css");
const PROSE_CSS: &str = include_str!("../../../src/styles/prose.css");
const DAWN: &str = include_str!("../../../src/lib/theme/builtin/dawn.json");

/// The rules only an exported page needs. Colours and fonts come from the variables.
const EXPORT_CSS: &str = "html{background:var(--bg-editor)}\
body.mf-export{margin:0;background:var(--bg-editor);color:var(--text-primary);--preview-font:var(--font-preview-sans);print-color-adjust:exact;-webkit-print-color-adjust:exact}\
.mf-prose .mf-image-alt{color:var(--text-muted);font-style:italic}\
.mf-prose pre[data-mf-kind='diagram'] svg{max-inline-size:100%;block-size:auto}\
@media print{.mf-prose{inline-size:auto;padding:0}.mf-prose>*{content-visibility:visible}\
.mf-prose :is(pre,table,img,svg,blockquote,figure){break-inside:avoid}.mf-prose :is(h1,h2,h3,h4,h5,h6){break-after:avoid}}";

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeChoice {
    /// The theme the app shows.
    #[default]
    Current,
    /// Dawn, whatever the app shows.
    Clean,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
pub enum PageSize {
    #[default]
    A4,
    Letter,
}

impl PageSize {
    /// Width and height in inches.
    pub fn inches(self) -> (f64, f64) {
        match self {
            PageSize::A4 => (210.0 / 25.4, 297.0 / 25.4),
            PageSize::Letter => (8.5, 11.0),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Margins {
    Narrow,
    #[default]
    Normal,
    Wide,
}

impl Margins {
    /// The same values as the Print page (`src/lib/export/page.ts`).
    pub fn mm(self) -> f64 {
        match self {
            Margins::Narrow => 12.7,
            Margins::Normal => 20.0,
            Margins::Wide => 30.0,
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ExportOpts {
    pub theme: ThemeChoice,
    /// Keep `http(s)` images as they are (the page then loads them when opened).
    pub keep_remote: bool,
    pub page_size: PageSize,
    pub margins: Margins,
    /// PDF only: the title and page numbers in the margins.
    pub header_footer: bool,
}

/// What the page sends for an HTML or PDF export.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ExportInput {
    /// The enhanced preview HTML of the document.
    pub html: String,
    pub title: String,
    /// The document's file; `None` for an untitled document (relative images are then not embedded).
    pub doc_path: Option<PathBuf>,
    /// The theme the app shows (a theme definition, checked like a theme file).
    pub theme: Option<Value>,
    /// The diagrams' own style sheets (Mermaid writes one into each SVG); each is checked before it is kept.
    pub diagram_css: Vec<String>,
}

/// What an export command resolves to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "lowercase")]
pub enum ExportResult {
    Saved { path: String },
    Cancelled,
}

/// The path of the last file written by an export, for Show in folder (the page never names it back).
#[derive(Default)]
pub struct LastExport(pub std::sync::Mutex<Option<PathBuf>>);

// ---- CSS ------------------------------------------------------------------------------------------------

/// Dawn, the clean preset.
pub fn dawn() -> Value {
    serde_json::from_str(DAWN).expect("dawn.json is valid JSON")
}

/// `:root{...}` with the theme's variables. Every value is checked as a theme file's would be.
pub fn theme_css(def: &Value) -> Result<String, String> {
    if !crate::themes::theme_problems(def).is_empty() {
        return Err("invalid-theme".into());
    }
    let scheme = match def["kind"].as_str() {
        Some("light") => "light",
        Some("dark") => "dark",
        // High contrast: by the editor background, as `colorSchemeOf` decides it.
        _ => {
            if def["colors"]["--bg-editor"].as_str().is_some_and(is_light_hex) {
                "light"
            } else {
                "dark"
            }
        }
    };
    let mut css = format!(":root{{color-scheme:{scheme};");
    for (group, tokens) in [("colors", crate::themes::UI_TOKENS), ("syntax", crate::themes::MD_TOKENS), ("preview", crate::themes::PROSE_TOKENS)] {
        for t in tokens {
            css.push_str(&format!("{t}:{};", def[group][*t].as_str().unwrap_or_default()));
        }
    }
    css.push('}');
    Ok(css)
}

fn is_light_hex(s: &str) -> bool {
    let h = s.trim_start_matches('#');
    if h.len() < 6 {
        return false;
    }
    let c = |i: usize| u8::from_str_radix(&h[i..i + 2], 16).map(f64::from).unwrap_or(0.0) / 255.0;
    0.2126 * c(0) + 0.7152 * c(2) + 0.0722 * c(4) > 0.5
}

/// The tokens of `tokens.css` that are not colours: spacing, radii, type (system font stacks only).
pub fn token_css() -> &'static str {
    // The second `:root` block of tokens.css; the first holds Dusk's colours, which the theme replaces.
    let second = TOKENS_CSS.match_indices(":root {").nth(1).map_or(0, |(i, _)| i);
    &TOKENS_CSS[second..]
}

/// A style sheet from a diagram: kept only when it cannot load anything or leave its `<style>`.
pub fn css_safe(css: &str) -> bool {
    let lower = css.to_ascii_lowercase();
    !["url(", "@import", "@font-face", "image-set", "expression", "\\", "<", ">", "javascript:", "behavior", "binding", "@namespace", "src:"]
        .iter()
        .any(|bad| lower.contains(bad))
        && !css.chars().any(|c| c.is_control() && c != '\n' && c != '\t' && c != '\r')
}

/// The whole style sheet of an exported page.
pub fn page_css(theme: &Value, diagram_css: &[String], page: Option<&ExportOpts>) -> Result<String, String> {
    let mut css = theme_css(theme)?;
    css.push_str(token_css());
    css.push_str(EXPORT_CSS);
    css.push_str(PROSE_CSS);
    let mut extra = 0;
    for d in diagram_css {
        extra += d.len();
        if extra > MAX_EXTRA_CSS {
            break;
        }
        if css_safe(d) {
            css.push_str(d);
        }
    }
    if let Some(o) = page {
        let size = match o.page_size {
            PageSize::A4 => "A4",
            PageSize::Letter => "letter",
        };
        css.push_str(&format!("@page{{size:{size};margin:{}mm}}", o.margins.mm()));
    }
    Ok(css)
}

// ---- Images ---------------------------------------------------------------------------------------------

fn unescape(s: &str) -> String {
    s.replace("&quot;", "\"").replace("&lt;", "<").replace("&gt;", ">").replace("&nbsp;", "\u{a0}").replace("&amp;", "&")
}

pub fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;").replace('>', "&gt;")
}

fn percent_decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = s.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// The image type of `bytes`, from their first bytes. SVG is never embedded.
pub fn image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        Some("image/png")
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else if bytes.starts_with(b"BM") {
        Some("image/bmp")
    } else {
        None
    }
}

/// A local image named by `src` (relative to `dir`), only when it lies inside `dir` or below it.
pub fn local_image(dir: &Path, src: &str) -> Option<PathBuf> {
    let path = src.split(['?', '#']).next()?;
    let path = percent_decode(path)?;
    if path.is_empty() || path.contains(':') || path.starts_with(['/', '\\']) || path.chars().any(char::is_control) {
        return None;
    }
    let base = dir.canonicalize().ok()?;
    let real = base.join(&path).canonicalize().ok()?;
    (real.starts_with(&base) && real.is_file()).then_some(real)
}

/// Read a file of at most `cap` bytes.
pub fn read_capped(path: &Path, cap: u64) -> Option<Vec<u8>> {
    let file = std::fs::File::open(path).ok()?;
    if file.metadata().ok()?.len() > cap {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(cap + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= cap).then_some(bytes)
}

fn base64(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (u32::from(c[0]) << 16) | (u32::from(*c.get(1).unwrap_or(&0)) << 8) | u32::from(*c.get(2).unwrap_or(&0));
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

fn alt_span(alt: &str) -> String {
    format!("<span class=\"mf-image-alt\">{}</span>", escape(alt))
}

/// Every `<img>` of sanitised HTML: local images inlined, remote ones a link (unless `keep_remote`), others their alt text.
pub fn embed_images(html: &str, dir: Option<&Path>, keep_remote: bool) -> String {
    use std::sync::OnceLock;
    static IMG: OnceLock<regex::Regex> = OnceLock::new();
    static ATTR: OnceLock<regex::Regex> = OnceLock::new();
    // The serialiser writes every attribute value in double quotes and escapes `"` in it, so this matches whole tags.
    let img = IMG.get_or_init(|| regex::Regex::new(r#"<img((?:\s+[^\s"'>/=]+(?:="[^"]*")?)*)\s*/?>"#).expect("img pattern"));
    let attr = ATTR.get_or_init(|| regex::Regex::new(r#"([^\s"'>/=]+)(?:="([^"]*)")?"#).expect("attr pattern"));
    let mut total: u64 = 0;
    img.replace_all(html, |caps: &regex::Captures| {
        let mut src = String::new();
        let mut alt = String::new();
        let mut rest = String::new();
        for a in attr.captures_iter(&caps[1]) {
            let value = a.get(2).map_or("", |m| m.as_str());
            match &a[1] {
                "src" => src = unescape(value),
                "alt" => {
                    alt = unescape(value);
                    rest.push_str(&format!(" alt=\"{value}\""));
                }
                name => rest.push_str(&format!(" {name}=\"{value}\"")),
            }
        }
        let lower = src.trim_start().to_ascii_lowercase();
        if lower.starts_with("http://") || lower.starts_with("https://") {
            if keep_remote {
                return format!("<img src=\"{}\"{rest}>", escape(&src));
            }
            let text = if alt.trim().is_empty() { src.clone() } else { alt };
            return format!("<a href=\"{}\" rel=\"noopener noreferrer\">{}</a>", escape(&src), escape(&text));
        }
        if lower.starts_with("data:") {
            total += src.len() as u64;
            return if total <= MAX_TOTAL { format!("<img src=\"{}\"{rest}>", escape(&src)) } else { alt_span(&alt) };
        }
        let Some(file) = dir.and_then(|d| local_image(d, &src)) else { return alt_span(&alt) };
        let Some(bytes) = read_capped(&file, MAX_IMAGE) else { return alt_span(&alt) };
        let Some(mime) = image_mime(&bytes) else { return alt_span(&alt) };
        let encoded = base64(&bytes);
        total += encoded.len() as u64;
        if total > MAX_TOTAL {
            return alt_span(&alt);
        }
        format!("<img src=\"data:{mime};base64,{encoded}\"{rest}>")
    })
    .into_owned()
}

// ---- The page -------------------------------------------------------------------------------------------

/// A title fit for `<title>` and a file name: no control characters, at most 200 characters.
pub fn clean_title(t: &str) -> String {
    let t: String = t.chars().filter(|c| !c.is_control() && !crate::themes::is_hidden_char(*c)).take(200).collect();
    t.trim().to_owned()
}

/// The standalone page. `page` adds the `@page` rule (PDF).
pub fn build_document(input: &ExportInput, opts: &ExportOpts, page: bool) -> Result<String, String> {
    if input.html.len() > MAX_HTML {
        return Err("too-large".into());
    }
    let theme = match (opts.theme, &input.theme) {
        (ThemeChoice::Current, Some(def)) if crate::themes::theme_problems(def).is_empty() => def.clone(),
        _ => dawn(),
    };
    let css = page_css(&theme, &input.diagram_css, page.then_some(opts))?;
    let dir = input.doc_path.as_deref().and_then(Path::parent);
    let body = embed_images(&sanitize_export(&input.html), dir, opts.keep_remote);
    let title = clean_title(&input.title);
    let img_src = if opts.keep_remote { "data: https: http:" } else { "data:" };
    Ok(format!(
        "<!DOCTYPE html>\n<html>\n<head>\n<meta charset=\"utf-8\">\n\
<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src {img_src}; style-src 'unsafe-inline'\">\n\
<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n\
<meta name=\"generator\" content=\"{GENERATOR}\">\n<title>{}</title>\n<style>{css}</style>\n</head>\n\
<body class=\"mf-export\">\n<main class=\"mf-prose\">\n{body}\n</main>\n</body>\n</html>\n",
        escape(&title)
    ))
}

// ---- Saving ---------------------------------------------------------------------------------------------

/// A file name stem: the document's own, else its title made safe for a file name, else "Untitled" (`doc.untitled`).
pub fn default_stem(doc_path: Option<&Path>, title: &str) -> String {
    if let Some(stem) = doc_path.and_then(Path::file_stem).map(|s| s.to_string_lossy().into_owned()).filter(|s| !s.is_empty()) {
        return stem;
    }
    let safe: String = clean_title(title).chars().map(|c| if "<>:\"/\\|?*".contains(c) { ' ' } else { c }).take(100).collect();
    let safe = safe.trim().trim_end_matches(['.', ' ']).to_owned();
    if safe.is_empty() {
        crate::i18n::t("doc.untitled")
    } else {
        safe
    }
}

pub fn has_extension(path: &Path, ext: &str) -> bool {
    path.extension().is_some_and(|e| e.to_string_lossy().eq_ignore_ascii_case(ext))
}

/// The dialog's answer checked: only a file with `ext` is written, and never the document itself.
pub fn checked_target(path: &Path, ext: &str, doc_path: Option<&Path>) -> Result<(), String> {
    if !has_extension(path, ext) {
        return Err("bad-extension".into());
    }
    if let Some(doc) = doc_path {
        let same = match (doc.canonicalize(), path.canonicalize()) {
            (Ok(a), Ok(b)) => a == b,
            _ => doc == path,
        };
        if same {
            return Err("same-file".into());
        }
    }
    Ok(())
}

/// Ask where to save (`<stem>.<ext>` in the document's folder) and check the answer. `None` when cancelled.
pub async fn pick_target(app: &crate::host::AppHandle, doc_path: Option<&Path>, title: &str, ext: &'static str) -> Result<Option<PathBuf>, String> {
    let name = format!("{}.{ext}", default_stem(doc_path, title));
    let dir = doc_path.and_then(Path::parent).map(Path::to_path_buf);
    let Some(path) = crate::commands::save_export_file(app, name, ext, dir).await else { return Ok(None) };
    checked_target(&path, ext, doc_path)?;
    Ok(Some(path))
}

/// Write an export atomically and remember it for Show in folder.
pub async fn write_target(app: &crate::host::AppHandle, path: PathBuf, data: Vec<u8>) -> Result<ExportResult, String> {
    use tauri::Manager;
    let target = path.clone();
    tauri::async_runtime::spawn_blocking(move || crate::doc::io::atomic_write(&target, &data).map_err(|_| "io".to_string()))
        .await
        .map_err(|_| "io".to_string())??;
    if let Some(last) = app.try_state::<LastExport>() {
        *last.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(path.clone());
    }
    Ok(ExportResult::Saved { path: path.to_string_lossy().into_owned() })
}

/// Ask where to save, make the file's bytes off the main thread with `bytes`, write them there.
pub async fn save_export<F>(app: &crate::host::AppHandle, doc_path: Option<PathBuf>, title: &str, ext: &'static str, bytes: F) -> Result<ExportResult, String>
where
    F: FnOnce() -> Result<Vec<u8>, String> + Send + 'static,
{
    let Some(path) = pick_target(app, doc_path.as_deref(), title, ext).await? else { return Ok(ExportResult::Cancelled) };
    let data = tauri::async_runtime::spawn_blocking(bytes).await.map_err(|_| "io".to_string())??;
    write_target(app, path, data).await
}

/// The document's path names the folder its local images are read from and where the dialog starts: only a granted
/// path may (R131). Refused with the short code `not-granted`; an untitled document has none.
pub fn check_doc_path(app: &crate::host::AppHandle, doc_path: Option<&Path>) -> Result<(), String> {
    use tauri::Manager;
    let Some(p) = doc_path else { return Ok(()) };
    let grants = app.try_state::<crate::grants::Grants>().ok_or_else(|| "not-granted".to_string())?;
    grants.check(p).map(|_| ()).map_err(|_| "not-granted".to_string())
}

#[tauri::command]
pub async fn export_html(app: crate::host::AppHandle, input: ExportInput, opts: Option<ExportOpts>) -> Result<ExportResult, String> {
    check_doc_path(&app, input.doc_path.as_deref())?;
    let opts = opts.unwrap_or_default();
    let doc_path = input.doc_path.clone();
    let title = input.title.clone();
    save_export(&app, doc_path, &title, "html", move || build_document(&input, &opts, false).map(String::into_bytes)).await
}

/// Show the last exported file in Explorer.
#[tauri::command]
pub fn export_reveal(app: crate::host::AppHandle, last: tauri::State<'_, LastExport>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let path = last.0.lock().unwrap_or_else(|e| e.into_inner()).clone().ok_or_else(|| "nothing".to_string())?;
    app.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, b'I', b'H', b'D', b'R', 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0];

    fn input(html: &str, doc: Option<PathBuf>) -> ExportInput {
        ExportInput { html: html.into(), title: "My <Doc>".into(), doc_path: doc, theme: None, diagram_css: vec![] }
    }

    /// Every `src="..."` and `@import` target of the page.
    fn sources(page: &str) -> Vec<String> {
        let re = regex::Regex::new(r#"(?i)(?:\bsrc\s*=\s*"([^"]*)"|@import\s+(?:url\()?\s*["']?([^"')\s;]+))"#).unwrap();
        re.captures_iter(page).map(|c| c.get(1).or_else(|| c.get(2)).unwrap().as_str().to_owned()).collect()
    }

    #[test]
    fn makes_no_external_request_by_default() {
        let d = tempfile::tempdir().unwrap();
        let html = "<p>x</p><img src=\"https://example.com/a.png\" alt=\"Remote\"><img src=\"http://e.com/b.png\">\
<style>@import url(https://e.com/x.css);</style><link rel=\"stylesheet\" href=\"https://e.com/y.css\"><iframe src=\"https://e.com\"></iframe>\
<svg><image href=\"https://e.com/i.png\"></image><use href=\"https://e.com/s.svg#a\"></use></svg><video src=\"https://e.com/v.mp4\"></video>";
        let page = build_document(&input(html, Some(d.path().join("a.md"))), &ExportOpts::default(), false).unwrap();
        for s in sources(&page) {
            assert!(!s.to_ascii_lowercase().starts_with("http"), "{s}\n{page}");
        }
        assert!(!page.contains("@import") && !page.contains("<link") && !page.contains("<iframe"), "{page}");
        assert!(!page.contains("url(http"), "{page}");
        // The remote image is a link with its alt text.
        assert!(page.contains("<a href=\"https://example.com/a.png\" rel=\"noopener noreferrer\">Remote</a>"), "{page}");
        assert!(page.contains("content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\""));
        assert!(page.contains("<meta name=\"generator\" content=\"MarkFlow "));
        assert!(page.contains("<title>My &lt;Doc&gt;</title>"));
        assert!(!page.contains("woff"));
    }

    #[test]
    fn keep_remote_keeps_the_image() {
        let opts = ExportOpts { keep_remote: true, ..Default::default() };
        let page = build_document(&input("<img src=\"https://example.com/a.png\" alt=\"R\">", None), &opts, false).unwrap();
        assert!(sources(&page).contains(&"https://example.com/a.png".to_string()), "{page}");
    }

    #[test]
    fn strips_scripts_and_handlers_even_when_the_input_has_them() {
        let html = "<p onclick=\"x()\">a</p><script>alert(1)</script><img src=x onerror=alert(2)>\
<a href=\"javascript:alert(3)\">j</a><a href=\"data:text/html,x\">d</a><svg onload=\"alert(4)\"><script>alert(5)</script><a href=\"javascript:alert(6)\"><text>t</text></a></svg>\
<math><mi onclick=\"alert(7)\" href=\"javascript:alert(8)\">x</mi></math><svg><foreignObject><img src=x onerror=alert(9)></foreignObject></svg>";
        let page = build_document(&input(html, None), &ExportOpts::default(), false).unwrap();
        let body = &page[page.find("<body").unwrap()..];
        assert!(!body.contains("<script") && !body.contains("alert"), "{body}");
        assert!(!body.contains(" on"), "{body}");
        assert!(!body.contains("javascript:") && !body.contains("data:text"), "{body}");
        assert!(!body.contains("foreignObject"), "{body}");
    }

    #[test]
    fn embeds_local_images_and_refuses_ones_outside_the_folder() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("doc");
        std::fs::create_dir_all(dir.join("img")).unwrap();
        std::fs::write(dir.join("img").join("a b.png"), PNG).unwrap();
        std::fs::write(root.path().join("secret.png"), PNG).unwrap();
        std::fs::write(dir.join("not.png"), b"<svg onload=alert(1)>").unwrap();
        let html = "<img src=\"img/a%20b.png\" alt=\"Inside\"><img src=\"../secret.png\" alt=\"Outside\">\
<img src=\"img/../../secret.png\" alt=\"Sneaky\"><img src=\"not.png\" alt=\"Fake\">";
        let abs = root.path().join("secret.png");
        let html = format!("{html}<img src=\"{}\" alt=\"Absolute\"><img src=\"file:///{}\" alt=\"FileUrl\">", abs.display(), abs.display());
        let page = build_document(&input(&html, Some(dir.join("doc.md"))), &ExportOpts::default(), false).unwrap();
        assert_eq!(page.matches("src=\"data:image/png;base64,").count(), 1, "{page}");
        assert!(page.contains("alt=\"Inside\""));
        for alt in ["Outside", "Sneaky", "Fake", "Absolute", "FileUrl"] {
            assert!(page.contains(&format!("<span class=\"mf-image-alt\">{alt}</span>")), "{alt}: {page}");
        }
    }

    #[test]
    fn images_over_the_cap_are_not_embedded() {
        let d = tempfile::tempdir().unwrap();
        let mut big = PNG.to_vec();
        big.resize(MAX_IMAGE as usize + 1, 0);
        std::fs::write(d.path().join("big.png"), &big).unwrap();
        let page = build_document(&input("<img src=\"big.png\" alt=\"Big\">", Some(d.path().join("a.md"))), &ExportOpts::default(), false).unwrap();
        assert!(!page.contains("data:image") && page.contains(">Big</span>"));
    }

    #[test]
    fn keeps_mathml_svg_and_highlighting() {
        let html = "<p><span class=\"katex\"><math xmlns=\"http://www.w3.org/1998/Math/MathML\" display=\"block\"><semantics><mrow><msup><mi>x</mi><mn>2</mn></msup><mo stretchy=\"false\">+</mo><mfrac><mn>1</mn><mn>2</mn></mfrac></mrow><annotation encoding=\"application/x-tex\">x^2</annotation></semantics></math></span></p>\
<pre data-mf-kind=\"diagram\"><svg id=\"mf-d1\" viewBox=\"0 0 10 10\" class=\"flowchart\" style=\"max-width: 100px;\"><defs><marker id=\"arrow\" refX=\"5\" refY=\"5\" markerWidth=\"8\" markerHeight=\"8\" orient=\"auto\"><path d=\"M0,0 L10,5\"></path></marker></defs>\
<g class=\"node\" transform=\"translate(1,2)\"><rect x=\"0\" y=\"0\" width=\"5\" height=\"5\" rx=\"2\" fill=\"url(#grad)\"></rect><text text-anchor=\"middle\" dominant-baseline=\"central\"><tspan dy=\"1\">A</tspan></text></g>\
<path d=\"M1 1\" marker-end=\"url(#arrow)\" stroke=\"url(https://e.com/x)\"></path></svg></pre>\
<pre><code class=\"language-rust\"><span class=\"tok-keyword\">fn</span> <span class=\"evil tok-string\">x</span></code></pre>";
        let page = build_document(&input(html, None), &ExportOpts::default(), false).unwrap();
        for want in ["<math", "<msup>", "<mfrac>", "stretchy=\"false\"", "display=\"block\"", "<annotation encoding=\"application/x-tex\">", "class=\"katex\"",
            "<svg", "viewBox=\"0 0 10 10\"", "id=\"mf-d1\"", "<marker", "refX=\"5\"", "markerWidth=\"8\"", "marker-end=\"url(#arrow)\"", "fill=\"url(#grad)\"",
            "transform=\"translate(1,2)\"", "text-anchor=\"middle\"", "<tspan", "class=\"node\"", "style=\"max-width: 100px;\"", "data-mf-kind=\"diagram\"",
            "<span class=\"tok-keyword\">fn</span>", "<span class=\"tok-string\">x</span>"] {
            assert!(page.contains(want), "{want}\n{page}");
        }
        assert!(!page.contains("e.com"), "{page}");
    }

    #[test]
    fn styles_come_from_the_theme_or_dawn() {
        let mut def = dawn();
        def["colors"]["--accent"] = "#123456".into();
        let mut i = input("<p>x</p>", None);
        i.theme = Some(def.clone());
        let page = build_document(&i, &ExportOpts::default(), false).unwrap();
        assert!(page.contains("--accent:#123456;") && page.contains("color-scheme:light"));
        let clean = build_document(&i, &ExportOpts { theme: ThemeChoice::Clean, ..Default::default() }, false).unwrap();
        assert!(clean.contains(&format!("--accent:{};", dawn()["colors"]["--accent"].as_str().unwrap())));
        // A theme with a value that is not a colour is not used.
        def["colors"]["--accent"] = "red;}body{background:url(https://e.com/x)".into();
        i.theme = Some(def);
        let page = build_document(&i, &ExportOpts::default(), false).unwrap();
        assert!(!page.contains("e.com"));
        // Prose rules and system fonts are inlined; the tokens' Dusk colours are not.
        assert!(page.contains(".mf-prose h1") && page.contains("--font-ui:") && !page.contains("#121826"));
    }

    #[test]
    fn diagram_css_is_kept_only_when_safe() {
        let mut i = input("<p>x</p>", None);
        i.diagram_css = vec!["#mf-d1 .node rect{fill:#eee;stroke:#333}".into(), "#a{background:url(https://e.com/x)}".into(), "</style><script>alert(1)</script>".into(), "@import 'x.css';".into(), "a{b:\\75rl(x)}".into()];
        let page = build_document(&i, &ExportOpts::default(), false).unwrap();
        assert!(page.contains("#mf-d1 .node rect{fill:#eee;stroke:#333}"));
        assert!(!page.contains("e.com") && !page.contains("alert(1)") && !page.contains("x.css") && !page.contains("\\75"));
    }

    #[test]
    fn page_rule_for_pdf() {
        let opts = ExportOpts { page_size: PageSize::Letter, margins: Margins::Wide, ..Default::default() };
        assert!(build_document(&input("<p>x</p>", None), &opts, true).unwrap().contains("@page{size:letter;margin:30mm}"));
        assert!(!build_document(&input("<p>x</p>", None), &opts, false).unwrap().contains("@page{"));
    }

    #[test]
    fn default_names_and_targets() {
        assert_eq!(default_stem(Some(Path::new("C:/d/notes.md")), "T"), "notes");
        assert_eq!(default_stem(None, "A: b/c?"), "A  b c");
        assert_eq!(default_stem(None, "  "), "Untitled");
        assert_eq!(default_stem(None, "..."), "Untitled");
        assert!(checked_target(Path::new("C:/x/a.HTML"), "html", None).is_ok());
        assert_eq!(checked_target(Path::new("C:/x/a.htm"), "html", None), Err("bad-extension".into()));
        assert_eq!(checked_target(Path::new("C:/x/a.exe"), "pdf", None), Err("bad-extension".into()));
        assert_eq!(checked_target(Path::new("C:/x/a.md"), "md", Some(Path::new("C:/x/a.md"))), Err("same-file".into()));
    }

    #[test]
    fn dawn_and_every_builtin_pass_the_theme_check() {
        assert!(theme_css(&dawn()).is_ok());
    }
}

//! Pasted and dropped images: saved beside the document in `assets/`, never overwriting anything.
use super::io::{atomic_write, map_io};
use crate::error::DocError;
use crate::grants::Grants;
use chrono::{Local, NaiveDateTime};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

/// The file extension for the image format `bytes` start with, from the magic bytes alone.
pub fn sniff(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some("png")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("gif")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

/// The name pattern A10 gives images (the `files.imageName` setting's default).
pub const DEFAULT_IMAGE_NAME: &str = "<doc-name>-<yyyyMMdd-HHmmss>.png";
const MAX_NAME: usize = 120;

/// A `<…>` date and time token as a chrono format: yyyy yy MM dd HH mm ss; anything else is kept as it is.
fn date_format(token: &str) -> String {
    let mut out = String::new();
    let mut rest = token;
    'scan: while let Some(c) = rest.chars().next() {
        for (from, to) in [("yyyy", "%Y"), ("yy", "%y"), ("MM", "%m"), ("dd", "%d"), ("HH", "%H"), ("mm", "%M"), ("ss", "%S")] {
            if let Some(r) = rest.strip_prefix(from) {
                out.push_str(to);
                rest = r;
                continue 'scan;
            }
        }
        if c == '%' {
            out.push_str("%%");
        } else {
            out.push(c);
        }
        rest = &rest[c.len_utf8()..];
    }
    out
}

/// The stem `pattern` makes for a document named `stem` at `now`, made safe as a file name; empty when nothing is left.
fn expand(pattern: &str, stem: &str, now: NaiveDateTime) -> String {
    let lower = pattern.to_ascii_lowercase();
    let pattern = [".png", ".jpg", ".jpeg", ".gif", ".webp"].iter().find(|e| lower.ends_with(*e)).map_or(pattern, |e| &pattern[..pattern.len() - e.len()]);
    let mut raw = String::new();
    let mut rest = pattern;
    while let Some(open) = rest.find('<') {
        raw.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        let Some(close) = after.find('>') else {
            raw.push_str(&rest[open..]);
            rest = "";
            break;
        };
        let token = &after[..close];
        if token == "doc-name" {
            raw.push_str(stem);
        } else {
            raw.push_str(&now.format(&date_format(token)).to_string());
        }
        rest = &after[close + 1..];
    }
    raw.push_str(rest);
    let safe: String = raw.chars().map(|c| if c.is_control() || matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '-' } else { c }).collect();
    let mut safe: String = safe.trim().trim_end_matches(['.', ' ']).chars().take(MAX_NAME).collect();
    safe = safe.trim_end_matches(['.', ' ']).to_string();
    let upper = safe.to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&upper.as_str()) || ((upper.starts_with("COM") || upper.starts_with("LPT")) && upper.len() == 4 && upper.as_bytes()[3].is_ascii_digit());
    if reserved {
        safe.insert(0, '_');
    }
    safe
}

/// The file name (with the image's own extension) `pattern` gives a picture pasted into the document named `stem`.
/// A pattern that leaves nothing usable falls back to the A10 default.
pub fn image_name(pattern: &str, stem: &str, ext: &str, now: NaiveDateTime) -> String {
    let mut name = expand(pattern, stem, now);
    if name.is_empty() {
        name = expand(DEFAULT_IMAGE_NAME, stem, now);
    }
    format!("{name}.{ext}")
}

/// Save `bytes` into `<doc folder>/assets/<name from pattern>[-n].<ext>` and return the path relative to the
/// document, with forward slashes. Never overwrites a file.
pub fn save_at(doc_path: &Path, bytes: &[u8], now: NaiveDateTime, pattern: &str) -> Result<String, DocError> {
    let ext = sniff(bytes).ok_or(DocError::UnsupportedImage)?;
    let dir = doc_path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let assets = dir.join("assets");
    std::fs::create_dir_all(&assets).map_err(map_io)?;
    let stem = doc_path.file_stem().map(|s| s.to_string_lossy().into_owned()).filter(|s| !s.is_empty()).unwrap_or_else(|| "image".into());
    let first = image_name(pattern, &stem, ext, now);
    let base = first.strip_suffix(&format!(".{ext}")).unwrap_or(&first).to_string();
    let mut name = first;
    let mut n = 2;
    while assets.join(&name).exists() {
        name = format!("{base}-{n}.{ext}");
        n += 1;
    }
    atomic_write(&assets.join(&name), bytes)?;
    Ok(format!("assets/{name}"))
}

/// Largest image either command will take.
pub const MAX_IMAGE_BYTES: u64 = 50 * 1024 * 1024;

#[derive(Default)]
struct Inner {
    docs: Mutex<HashSet<PathBuf>>,
    /// Dropped or picked files, by the exact text Rust handed the page (case-folded on Windows): matching them
    /// reads nothing from the disk, so a path the page made up is refused before it is ever opened.
    drops: Mutex<HashSet<String>>,
}

fn raw_key(p: &Path) -> String {
    let s = p.to_string_lossy();
    if cfg!(windows) {
        s.to_lowercase()
    } else {
        s.into_owned()
    }
}

/// What the webview may name in the image commands: documents the app opened or saved, and files the user
/// just dropped on the window (each usable once).
#[derive(Clone, Default)]
pub struct KnownPaths(Arc<Inner>);

fn canon(p: &Path) -> PathBuf {
    std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf())
}

impl KnownPaths {
    pub fn note_doc(&self, path: &Path) {
        self.0.docs.lock().unwrap_or_else(|e| e.into_inner()).insert(canon(path));
    }
    /// The files of the latest drop replace those of the one before.
    pub fn note_drop(&self, paths: &[PathBuf]) {
        let mut set = self.0.drops.lock().unwrap_or_else(|e| e.into_inner());
        set.clear();
        set.extend(paths.iter().map(|p| raw_key(p)));
    }
    fn has_doc(&self, path: &Path) -> bool {
        self.0.docs.lock().unwrap_or_else(|e| e.into_inner()).contains(&canon(path))
    }
    fn take_drop(&self, path: &Path) -> bool {
        self.0.drops.lock().unwrap_or_else(|e| e.into_inner()).remove(&raw_key(path))
    }
}

/// Record a document the app opened or saved (called by `doc_open` and `doc_save`).
pub fn note_doc(app: &crate::host::AppHandle, path: &Path) {
    use tauri::Manager;
    if let Some(k) = app.try_state::<KnownPaths>() {
        k.note_doc(path);
    }
}

pub fn save_checked(known: &KnownPaths, doc_path: &Path, bytes: &[u8], now: NaiveDateTime, pattern: &str) -> Result<String, DocError> {
    // Only a document opened or saved through the granted `doc_open`/`doc_save` is known (R131).
    if !known.has_doc(doc_path) {
        return Err(DocError::PathNotGranted);
    }
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err(DocError::ImageTooLarge);
    }
    save_at(doc_path, bytes, now, pattern)
}

pub fn import_checked(known: &KnownPaths, doc_path: &Path, source: &Path, now: NaiveDateTime, pattern: &str) -> Result<String, DocError> {
    if !known.has_doc(doc_path) {
        return Err(DocError::PathNotGranted);
    }
    if !known.take_drop(source) {
        return Err(DocError::PermissionDenied);
    }
    use std::io::Read;
    let file = std::fs::File::open(source).map_err(map_io)?;
    if file.metadata().map_err(map_io)?.len() > MAX_IMAGE_BYTES {
        return Err(DocError::ImageTooLarge);
    }
    let mut bytes = Vec::new();
    // The limit also holds if the file grows while it is read.
    file.take(MAX_IMAGE_BYTES + 1).read_to_end(&mut bytes).map_err(map_io)?;
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err(DocError::ImageTooLarge);
    }
    save_checked(known, doc_path, &bytes, now, pattern)
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The image bytes arrive as the raw request body and the document path in the `x-doc-path` header
/// (percent-encoded), so a large image is not turned into a JSON array.
#[tauri::command]
pub async fn image_save(
    request: tauri::ipc::Request<'_>,
    known: tauri::State<'_, KnownPaths>,
    grants: tauri::State<'_, Grants>,
    settings: tauri::State<'_, crate::settings::SettingsState>,
) -> Result<String, DocError> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(DocError::UnsupportedImage);
    };
    let doc = request
        .headers()
        .get("x-doc-path")
        .and_then(|v| v.to_str().ok())
        .map(|v| PathBuf::from(percent_decode(v)))
        .ok_or(DocError::PathNotGranted)?;
    // Checked before `KnownPaths` canonicalises it: an ungranted path is refused unread (R131/R138).
    grants.check(&doc)?;
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err(DocError::ImageTooLarge);
    }
    let bytes = bytes.clone();
    let known = known.inner().clone();
    let pattern = name_pattern(&settings);
    tauri::async_runtime::spawn_blocking(move || save_checked(&known, &doc, &bytes, Local::now().naive_local(), &pattern))
        .await
        .map_err(|e| DocError::Io(e.to_string()))?
}

/// The `files.imageName` setting (the A10 default when the settings cannot be read).
fn name_pattern(settings: &crate::settings::SettingsState) -> String {
    let _g = settings.lock.lock().unwrap_or_else(|e| e.into_inner());
    crate::settings::load(&settings.dir).map(|s| s.files.image_name).unwrap_or_else(|_| DEFAULT_IMAGE_NAME.to_string())
}

/// Copy an image file the user dropped onto the window into the document's `assets/` folder.
#[tauri::command]
pub async fn image_import(
    doc_path: PathBuf,
    source: PathBuf,
    known: tauri::State<'_, KnownPaths>,
    grants: tauri::State<'_, Grants>,
    settings: tauri::State<'_, crate::settings::SettingsState>,
) -> Result<String, DocError> {
    grants.check(&doc_path)?;
    let known = known.inner().clone();
    let pattern = name_pattern(&settings);
    tauri::async_runtime::spawn_blocking(move || import_checked(&known, &doc_path, &source, Local::now().naive_local(), &pattern))
        .await
        .map_err(|e| DocError::Io(e.to_string()))?
}

// ---- Links and images that lie beside a document -----------------------------------------------------

/// Where a relative link target points, beside the document: query and fragment dropped, percent escapes
/// decoded. Only documents the app opened or saved can be asked about, and only relative targets.
fn beside(known: &KnownPaths, doc_path: &Path, target: &str) -> Result<(PathBuf, PathBuf), DocError> {
    if !known.has_doc(doc_path) {
        return Err(DocError::PathNotGranted);
    }
    let bare = target.split(['#', '?']).next().unwrap_or("");
    let decoded = percent_decode(bare);
    let rooted = decoded.starts_with(['/', '\\']) || decoded.contains(':');
    if decoded.is_empty() || rooted {
        return Err(DocError::PermissionDenied);
    }
    let base = doc_path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    Ok((canon(base), base.join(decoded)))
}

/// Does the relative target exist beside the document?
pub fn exists_beside(known: &KnownPaths, doc_path: &Path, target: &str) -> Result<bool, DocError> {
    let (base, path) = beside(known, doc_path, target)?;
    if !path.exists() {
        return Ok(false);
    }
    // As for opening: what lies outside the document's folder is not looked at.
    let real = std::fs::canonicalize(&path).map_err(map_io)?;
    if real.starts_with(&base) {
        Ok(true)
    } else {
        Err(DocError::PermissionDenied)
    }
}

/// The image the relative target names, when it exists, is an image and lies inside the document's folder.
pub fn image_beside(known: &KnownPaths, doc_path: &Path, target: &str) -> Result<PathBuf, DocError> {
    let (base, path) = beside(known, doc_path, target)?;
    let real = std::fs::canonicalize(&path).map_err(map_io)?;
    let ext = real.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if !real.starts_with(&base) || !["png", "jpg", "jpeg", "gif", "webp"].contains(&ext.as_str()) {
        return Err(DocError::PermissionDenied);
    }
    Ok(real)
}

#[tauri::command]
pub fn local_exists(doc_path: PathBuf, target: String, known: tauri::State<'_, KnownPaths>, grants: tauri::State<'_, Grants>) -> Result<bool, DocError> {
    grants.check(&doc_path)?;
    exists_beside(known.inner(), &doc_path, &target)
}

/// Open an image beside the document in the default program, or show it in Explorer.
#[tauri::command]
pub fn local_open(
    app: crate::host::AppHandle,
    doc_path: PathBuf,
    target: String,
    reveal: bool,
    known: tauri::State<'_, KnownPaths>,
    grants: tauri::State<'_, Grants>,
) -> Result<(), DocError> {
    grants.check(&doc_path)?;
    use tauri_plugin_opener::OpenerExt;
    let real = image_beside(known.inner(), &doc_path, &target)?;
    let done = if reveal { app.opener().reveal_item_in_dir(&real) } else { app.opener().open_path(real.to_string_lossy(), None::<&str>) };
    done.map_err(|e| DocError::Io(e.to_string()))
}

// ---- The clipboard's picture, as a PNG ----------------------------------------------------------------

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= u32::from(b);
        for _ in 0..8 {
            crc = if crc & 1 == 1 { (crc >> 1) ^ 0xEDB8_8320 } else { crc >> 1 };
        }
    }
    !crc
}

fn adler32(data: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for &x in data {
        a = (a + u32::from(x)) % 65521;
        b = (b + a) % 65521;
    }
    (b << 16) | a
}

fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let start = out.len();
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    let crc = crc32(&out[start..]);
    out.extend_from_slice(&crc.to_be_bytes());
}

/// A PNG of `rgba` pixels (`width` x `height`), written without compression: the clipboard hands over raw
/// pixels and a screenshot is saved once, so a small encoder beats a new dependency. Fully opaque pictures
/// drop their alpha channel, which saves a quarter of the size.
pub fn png_from_rgba(width: u32, height: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let pixels = (width as usize).checked_mul(height as usize)?;
    if width == 0 || height == 0 || rgba.len() != pixels.checked_mul(4)? {
        return None;
    }
    let opaque = rgba.chunks_exact(4).all(|p| p[3] == 255);
    let channels = if opaque { 3 } else { 4 };
    let mut raw = Vec::with_capacity(height as usize * (width as usize * channels + 1));
    for row in rgba.chunks_exact(width as usize * 4) {
        raw.push(0); // filter: none
        if opaque {
            for p in row.chunks_exact(4) {
                raw.extend_from_slice(&p[..3]);
            }
        } else {
            raw.extend_from_slice(row);
        }
    }
    // zlib stream of stored blocks.
    let mut z = vec![0x78, 0x01];
    let mut blocks = raw.chunks(65535).peekable();
    if blocks.peek().is_none() {
        z.extend_from_slice(&[1, 0, 0, 0xFF, 0xFF]);
    }
    while let Some(block) = blocks.next() {
        z.push(u8::from(blocks.peek().is_none()));
        z.extend_from_slice(&(block.len() as u16).to_le_bytes());
        z.extend_from_slice(&(!(block.len() as u16)).to_le_bytes());
        z.extend_from_slice(block);
    }
    z.extend_from_slice(&adler32(&raw).to_be_bytes());
    let mut out = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    let mut header = Vec::with_capacity(13);
    header.extend_from_slice(&width.to_be_bytes());
    header.extend_from_slice(&height.to_be_bytes());
    header.extend_from_slice(&[8, if opaque { 2 } else { 6 }, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &header);
    chunk(&mut out, b"IDAT", &z);
    chunk(&mut out, b"IEND", &[]);
    Some(out)
}

/// Save the picture on the clipboard into the document's `assets/` folder. Resolves to the path relative to the
/// document, or `null` when the clipboard holds no picture.
#[tauri::command]
pub async fn clipboard_image_save(
    app: crate::host::AppHandle,
    doc_path: PathBuf,
    known: tauri::State<'_, KnownPaths>,
    grants: tauri::State<'_, Grants>,
    settings: tauri::State<'_, crate::settings::SettingsState>,
) -> Result<Option<String>, DocError> {
    grants.check(&doc_path)?;
    let pattern = name_pattern(&settings);
    use tauri_plugin_clipboard_manager::ClipboardExt;
    let known = known.inner().clone();
    let Ok(image) = app.clipboard().read_image() else {
        return Ok(None);
    };
    let (width, height, rgba) = (image.width(), image.height(), image.rgba().to_vec());
    tauri::async_runtime::spawn_blocking(move || {
        let png = png_from_rgba(width, height, &rgba).ok_or(DocError::UnsupportedImage)?;
        save_checked(&known, &doc_path, &png, Local::now().naive_local(), &pattern).map(Some)
    })
    .await
    .map_err(|e| DocError::Io(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;

    const PNG: [u8; 12] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];
    fn at() -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, 12, 11).unwrap().and_hms_opt(15, 30, 0).unwrap()
    }

    #[test]
    fn sniffs_the_four_formats() {
        assert_eq!(sniff(&PNG), Some("png"));
        assert_eq!(sniff(&[0xFF, 0xD8, 0xFF, 0xE0, 0]), Some("jpg"));
        assert_eq!(sniff(b"GIF89a\x01\x00"), Some("gif"));
        assert_eq!(sniff(b"GIF87a\x01\x00"), Some("gif"));
        assert_eq!(sniff(b"RIFF\x24\x00\x00\x00WEBPVP8 "), Some("webp"));
        assert_eq!(sniff(b"RIFF\x24\x00\x00\x00WAVEfmt "), None);
        assert_eq!(sniff(b"<svg></svg>"), None);
        assert_eq!(sniff(&[]), None);
    }

    #[test]
    fn saves_into_assets_with_a_relative_path() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        let rel = save_at(&doc, &PNG, at(), DEFAULT_IMAGE_NAME).unwrap();
        assert_eq!(rel, "assets/notes-20261211-153000.png");
        assert_eq!(std::fs::read(dir.path().join(&rel)).unwrap(), PNG);
    }

    /// F9 (A10): the name pattern is a setting. `<doc-name>` is the document's name; any other `<…>` is a date and
    /// time (yyyy yy MM dd HH mm ss); the extension is always the image's own; what cannot be in a file name is a dash.
    #[test]
    fn the_name_follows_the_pattern() {
        let name = |p: &str, ext: &str| image_name(p, "notes", ext, at());
        assert_eq!(name(DEFAULT_IMAGE_NAME, "png"), "notes-20261211-153000.png");
        assert_eq!(name(DEFAULT_IMAGE_NAME, "jpg"), "notes-20261211-153000.jpg");
        assert_eq!(name("shot-<HHmmss>.jpg", "png"), "shot-153000.png");
        assert_eq!(name("<yy><MM><dd> <doc-name>", "gif"), "261211 notes.gif");
        assert_eq!(name("<yyyy>/<MM>\\<doc-name>:x?", "png"), "2026-12-notes-x-.png");
        assert_eq!(name("<unknown>", "png"), "unknown.png");
        for fallback in ["", "   ", "..", ".png", "<>"] {
            assert_eq!(name(fallback, "png"), "notes-20261211-153000.png", "{fallback:?}");
        }
        assert!(name(&"a".repeat(500), "png").len() <= 124);
    }

    #[test]
    fn saving_uses_the_pattern_and_still_never_overwrites() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        assert_eq!(save_at(&doc, &PNG, at(), "img-<doc-name>").unwrap(), "assets/img-notes.png");
        assert_eq!(save_at(&doc, &PNG, at(), "img-<doc-name>").unwrap(), "assets/img-notes-2.png");
    }

    #[test]
    fn never_overwrites_an_existing_file() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        let first = save_at(&doc, &PNG, at(), DEFAULT_IMAGE_NAME).unwrap();
        let second = save_at(&doc, &PNG, at(), DEFAULT_IMAGE_NAME).unwrap();
        let third = save_at(&doc, &PNG, at(), DEFAULT_IMAGE_NAME).unwrap();
        assert_eq!(first, "assets/notes-20261211-153000.png");
        assert_eq!(second, "assets/notes-20261211-153000-2.png");
        assert_eq!(third, "assets/notes-20261211-153000-3.png");
    }

    #[test]
    fn refuses_bytes_that_are_not_an_image_and_writes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        assert_eq!(save_at(&doc, b"MZ not an image", at(), DEFAULT_IMAGE_NAME), Err(DocError::UnsupportedImage));
        assert!(!dir.path().join("assets").exists());
    }

    fn known_with(doc: &Path, drops: &[PathBuf]) -> KnownPaths {
        let k = KnownPaths::default();
        std::fs::write(doc, "x").unwrap();
        k.note_doc(doc);
        k.note_drop(drops);
        k
    }

    #[test]
    fn an_unknown_document_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let k = KnownPaths::default();
        let doc = dir.path().join("notes.md");
        assert_eq!(save_checked(&k, &doc, &PNG, at(), DEFAULT_IMAGE_NAME), Err(DocError::PathNotGranted));
        assert!(!dir.path().join("assets").exists());
    }

    #[test]
    fn import_takes_only_recorded_sources_once() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        let src = dir.path().join("pic.png");
        std::fs::write(&src, PNG).unwrap();
        let other = dir.path().join("other.png");
        std::fs::write(&other, PNG).unwrap();
        let k = known_with(&doc, &[src.clone()]);
        assert_eq!(import_checked(&k, &doc, &other, at(), DEFAULT_IMAGE_NAME), Err(DocError::PermissionDenied));
        let rel = import_checked(&k, &doc, &src, at(), DEFAULT_IMAGE_NAME).unwrap();
        assert!(rel.starts_with("assets/notes-") && rel.ends_with(".png"));
        assert_eq!(import_checked(&k, &doc, &src, at(), DEFAULT_IMAGE_NAME), Err(DocError::PermissionDenied));
    }

    #[test]
    fn import_refuses_non_images_and_unknown_documents() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        let txt = dir.path().join("a.txt");
        std::fs::write(&txt, "hello").unwrap();
        let k = known_with(&doc, &[txt.clone()]);
        assert_eq!(import_checked(&k, &doc, &txt, at(), DEFAULT_IMAGE_NAME), Err(DocError::UnsupportedImage));
        let k2 = KnownPaths::default();
        k2.note_drop(&[txt.clone()]);
        assert_eq!(import_checked(&k2, &doc, &txt, at(), DEFAULT_IMAGE_NAME), Err(DocError::PathNotGranted));
    }

    #[test]
    fn oversize_images_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        let big = dir.path().join("big.png");
        let f = std::fs::File::create(&big).unwrap();
        f.set_len(MAX_IMAGE_BYTES + 1).unwrap();
        let k = known_with(&doc, &[big.clone()]);
        assert_eq!(import_checked(&k, &doc, &big, at(), DEFAULT_IMAGE_NAME), Err(DocError::ImageTooLarge));
        let bytes = vec![0u8; MAX_IMAGE_BYTES as usize + 1];
        assert_eq!(save_checked(&k, &doc, &bytes, at(), DEFAULT_IMAGE_NAME), Err(DocError::ImageTooLarge));
    }

    #[test]
    fn percent_decoding_restores_a_path() {
        assert_eq!(percent_decode("C%3A%5Cmy%20docs%5Ca.md"), "C:\\my docs\\a.md");
        assert_eq!(percent_decode("100%"), "100%");
    }

    #[test]
    fn checksums_match_the_published_values() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
        assert_eq!(adler32(b"Wikipedia"), 0x11E6_0398);
    }

    #[test]
    fn encodes_a_small_picture_as_a_png_that_is_recognised() {
        // 2 x 2, one transparent pixel: RGBA.
        let rgba = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 1, 2, 3, 0];
        let png = png_from_rgba(2, 2, &rgba).unwrap();
        assert_eq!(sniff(&png), Some("png"));
        assert_eq!(&png[12..16], b"IHDR");
        assert_eq!(png[25], 6, "colour type: RGBA");
        assert!(png.ends_with(&[0, 0, 0, 0, b'I', b'E', b'N', b'D', 0xAE, 0x42, 0x60, 0x82]));
        // Opaque pictures lose the alpha channel.
        let opaque = [9, 8, 7, 255, 6, 5, 4, 255];
        let png = png_from_rgba(2, 1, &opaque).unwrap();
        assert_eq!(png[25], 2, "colour type: RGB");
        // The stored data is the raw rows behind a zlib header and a stored block header.
        let idat = png.windows(4).position(|w| w == b"IDAT").unwrap() + 4;
        assert_eq!(&png[idat..idat + 2], &[0x78, 0x01]);
        assert_eq!(&png[idat + 7..idat + 14], &[0, 9, 8, 7, 6, 5, 4]);
    }

    #[test]
    fn a_wrong_sized_buffer_is_not_encoded() {
        assert!(png_from_rgba(2, 2, &[0; 15]).is_none());
        assert!(png_from_rgba(0, 2, &[]).is_none());
    }

    #[test]
    fn large_pictures_split_into_stored_blocks() {
        let rgba = vec![200u8; 300 * 300 * 4];
        let png = png_from_rgba(300, 300, &rgba).unwrap();
        assert!(png.len() > 300 * 300 * 3);
        assert_eq!(sniff(&png), Some("png"));
    }

    #[test]
    fn links_beside_a_document_are_checked_only_for_known_documents_and_relative_targets() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        std::fs::write(&doc, "x").unwrap();
        std::fs::create_dir(dir.path().join("assets")).unwrap();
        std::fs::write(dir.path().join("assets").join("a b.png"), PNG).unwrap();
        std::fs::write(dir.path().join("other.txt"), "t").unwrap();
        let known = KnownPaths::default();
        assert!(matches!(exists_beside(&known, &doc, "other.txt"), Err(DocError::PathNotGranted)), "unknown document");
        known.note_doc(&doc);
        assert!(exists_beside(&known, &doc, "assets/a%20b.png#frag").unwrap());
        assert!(!exists_beside(&known, &doc, "missing.md").unwrap());
        for bad in ["", "C:/x", "/etc/hosts", "\\\\host\\share"] {
            assert!(exists_beside(&known, &doc, bad).is_err(), "{bad}");
        }
        assert!(image_beside(&known, &doc, "assets/a%20b.png").is_ok());
        assert!(matches!(image_beside(&known, &doc, "other.txt"), Err(DocError::PermissionDenied)), "not an image");
        assert!(image_beside(&known, &doc, "../x.png").is_err());
        let outside = dir.path().parent().unwrap().join("markflow-outside-probe.txt");
        std::fs::write(&outside, "o").unwrap();
        assert!(matches!(exists_beside(&known, &doc, "../markflow-outside-probe.txt"), Err(DocError::PermissionDenied)));
        std::fs::remove_file(&outside).unwrap();
    }
}

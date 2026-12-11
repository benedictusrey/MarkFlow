//! Pasted and dropped images: saved beside the document in `assets/`, never overwriting anything.
use super::io::{atomic_write, map_io};
use crate::error::DocError;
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

/// Save `bytes` into `<doc folder>/assets/<doc-stem>-<yyyyMMdd-HHmmss>[-n].<ext>` and return the path
/// relative to the document, with forward slashes.
pub fn save_at(doc_path: &Path, bytes: &[u8], now: NaiveDateTime) -> Result<String, DocError> {
    let ext = sniff(bytes).ok_or(DocError::UnsupportedImage)?;
    let dir = doc_path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let assets = dir.join("assets");
    std::fs::create_dir_all(&assets).map_err(map_io)?;
    let stem = doc_path.file_stem().map(|s| s.to_string_lossy().into_owned()).filter(|s| !s.is_empty()).unwrap_or_else(|| "image".into());
    let stamp = now.format("%Y%m%d-%H%M%S");
    let mut name = format!("{stem}-{stamp}.{ext}");
    let mut n = 2;
    while assets.join(&name).exists() {
        name = format!("{stem}-{stamp}-{n}.{ext}");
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
    drops: Mutex<HashSet<PathBuf>>,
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
        set.extend(paths.iter().map(|p| canon(p)));
    }
    fn has_doc(&self, path: &Path) -> bool {
        self.0.docs.lock().unwrap_or_else(|e| e.into_inner()).contains(&canon(path))
    }
    fn take_drop(&self, path: &Path) -> bool {
        self.0.drops.lock().unwrap_or_else(|e| e.into_inner()).remove(&canon(path))
    }
}

/// Record a document the app opened or saved (called by `doc_open` and `doc_save`).
pub fn note_doc(app: &tauri::AppHandle, path: &Path) {
    use tauri::Manager;
    if let Some(k) = app.try_state::<KnownPaths>() {
        k.note_doc(path);
    }
}

pub fn save_checked(known: &KnownPaths, doc_path: &Path, bytes: &[u8], now: NaiveDateTime) -> Result<String, DocError> {
    if !known.has_doc(doc_path) {
        return Err(DocError::PermissionDenied);
    }
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err(DocError::ImageTooLarge);
    }
    save_at(doc_path, bytes, now)
}

pub fn import_checked(known: &KnownPaths, doc_path: &Path, source: &Path, now: NaiveDateTime) -> Result<String, DocError> {
    if !known.has_doc(doc_path) || !known.take_drop(source) {
        return Err(DocError::PermissionDenied);
    }
    use std::io::Read;
    let mut file = std::fs::File::open(source).map_err(map_io)?;
    if file.metadata().map_err(map_io)?.len() > MAX_IMAGE_BYTES {
        return Err(DocError::ImageTooLarge);
    }
    let mut bytes = Vec::new();
    // The limit also holds if the file grows while it is read.
    file.take(MAX_IMAGE_BYTES + 1).read_to_end(&mut bytes).map_err(map_io)?;
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err(DocError::ImageTooLarge);
    }
    save_checked(known, doc_path, &bytes, now)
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
pub async fn image_save(request: tauri::ipc::Request<'_>, known: tauri::State<'_, KnownPaths>) -> Result<String, DocError> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(DocError::UnsupportedImage);
    };
    let doc = request
        .headers()
        .get("x-doc-path")
        .and_then(|v| v.to_str().ok())
        .map(|v| PathBuf::from(percent_decode(v)))
        .ok_or(DocError::PermissionDenied)?;
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err(DocError::ImageTooLarge);
    }
    let bytes = bytes.clone();
    let known = known.inner().clone();
    tauri::async_runtime::spawn_blocking(move || save_checked(&known, &doc, &bytes, Local::now().naive_local()))
        .await
        .map_err(|e| DocError::Io(e.to_string()))?
}

/// Copy an image file the user dropped onto the window into the document's `assets/` folder.
#[tauri::command]
pub async fn image_import(doc_path: PathBuf, source: PathBuf, known: tauri::State<'_, KnownPaths>) -> Result<String, DocError> {
    let known = known.inner().clone();
    tauri::async_runtime::spawn_blocking(move || import_checked(&known, &doc_path, &source, Local::now().naive_local()))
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
        let rel = save_at(&doc, &PNG, at()).unwrap();
        assert_eq!(rel, "assets/notes-20261211-153000.png");
        assert_eq!(std::fs::read(dir.path().join(&rel)).unwrap(), PNG);
    }

    #[test]
    fn never_overwrites_an_existing_file() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        let first = save_at(&doc, &PNG, at()).unwrap();
        let second = save_at(&doc, &PNG, at()).unwrap();
        let third = save_at(&doc, &PNG, at()).unwrap();
        assert_eq!(first, "assets/notes-20261211-153000.png");
        assert_eq!(second, "assets/notes-20261211-153000-2.png");
        assert_eq!(third, "assets/notes-20261211-153000-3.png");
    }

    #[test]
    fn refuses_bytes_that_are_not_an_image_and_writes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        assert_eq!(save_at(&doc, b"MZ not an image", at()), Err(DocError::UnsupportedImage));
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
        assert_eq!(save_checked(&k, &doc, &PNG, at()), Err(DocError::PermissionDenied));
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
        assert_eq!(import_checked(&k, &doc, &other, at()), Err(DocError::PermissionDenied));
        let rel = import_checked(&k, &doc, &src, at()).unwrap();
        assert!(rel.starts_with("assets/notes-") && rel.ends_with(".png"));
        assert_eq!(import_checked(&k, &doc, &src, at()), Err(DocError::PermissionDenied));
    }

    #[test]
    fn import_refuses_non_images_and_unknown_documents() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        let txt = dir.path().join("a.txt");
        std::fs::write(&txt, "hello").unwrap();
        let k = known_with(&doc, &[txt.clone()]);
        assert_eq!(import_checked(&k, &doc, &txt, at()), Err(DocError::UnsupportedImage));
        let k2 = KnownPaths::default();
        k2.note_drop(&[txt.clone()]);
        assert_eq!(import_checked(&k2, &doc, &txt, at()), Err(DocError::PermissionDenied));
    }

    #[test]
    fn oversize_images_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        let big = dir.path().join("big.png");
        let f = std::fs::File::create(&big).unwrap();
        f.set_len(MAX_IMAGE_BYTES + 1).unwrap();
        let k = known_with(&doc, &[big.clone()]);
        assert_eq!(import_checked(&k, &doc, &big, at()), Err(DocError::ImageTooLarge));
        let bytes = vec![0u8; MAX_IMAGE_BYTES as usize + 1];
        assert_eq!(save_checked(&k, &doc, &bytes, at()), Err(DocError::ImageTooLarge));
    }

    #[test]
    fn percent_decoding_restores_a_path() {
        assert_eq!(percent_decode("C%3A%5Cmy%20docs%5Ca.md"), "C:\\my docs\\a.md");
        assert_eq!(percent_decode("100%"), "100%");
    }
}

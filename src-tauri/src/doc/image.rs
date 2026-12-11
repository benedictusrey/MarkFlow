//! Pasted and dropped images: saved beside the document in `assets/`, never overwriting anything.
use super::io::{atomic_write, map_io};
use crate::error::DocError;
use chrono::{Local, NaiveDateTime};
use std::path::{Path, PathBuf};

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

#[tauri::command]
pub fn image_save(doc_path: PathBuf, bytes: Vec<u8>) -> Result<String, DocError> {
    save_at(&doc_path, &bytes, Local::now().naive_local())
}

/// Copy an image file (dropped onto the window) into the document's `assets/` folder.
#[tauri::command]
pub fn image_import(doc_path: PathBuf, source: PathBuf) -> Result<String, DocError> {
    // Read at most a bit more than a header first, so a huge non-image file is refused without loading it.
    use std::io::Read;
    let mut head = [0u8; 12];
    let n = std::fs::File::open(&source).map_err(map_io)?.read(&mut head).map_err(map_io)?;
    if sniff(&head[..n]).is_none() {
        return Err(DocError::UnsupportedImage);
    }
    let bytes = std::fs::read(&source).map_err(map_io)?;
    save_at(&doc_path, &bytes, Local::now().naive_local())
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

    #[test]
    fn import_copies_an_image_file_and_refuses_others() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("notes.md");
        let src = dir.path().join("pic.png");
        std::fs::write(&src, PNG).unwrap();
        let rel = image_import(doc.clone(), src).unwrap();
        assert!(rel.starts_with("assets/notes-") && rel.ends_with(".png"));
        let txt = dir.path().join("a.txt");
        std::fs::write(&txt, "hello").unwrap();
        assert_eq!(image_import(doc, txt), Err(DocError::UnsupportedImage));
    }
}

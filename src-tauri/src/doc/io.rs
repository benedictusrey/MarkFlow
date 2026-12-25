//! Document open/save: encoding-aware, atomic, never loses the original on failure.
use super::encoding::{self, Enc, Eol};
use super::history::History;
use super::watch::Watcher;
use crate::error::DocError;
use crate::grants::{Access, Grants};
use serde::{Serialize, Serializer};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

fn ms_since_epoch<S: Serializer>(t: &SystemTime, s: S) -> Result<S::Ok, S::Error> {
    let ms = t.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    s.serialize_u64(ms)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedDoc {
    pub path: PathBuf,
    pub text: String,
    pub encoding: Enc,
    pub bom: bool,
    pub eol: Eol,
    /// True when the file mixed line endings; `eol` is then the majority and saving writes it everywhere.
    pub mixed_eol: bool,
    /// True when the file had malformed bytes: saving would replace them with U+FFFD.
    pub lossy: bool,
    #[serde(serialize_with = "ms_since_epoch")]
    pub mtime: SystemTime,
    /// Opened through a link of another document's preview (R138): it may be read, not written. Save goes to Save as.
    pub link_only: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct SaveInfo {
    #[serde(serialize_with = "ms_since_epoch")]
    pub mtime: SystemTime,
    pub size: u64,
}

/// Map an OS error to the user-facing failure kind.
pub fn map_io(e: std::io::Error) -> DocError {
    use std::io::ErrorKind;
    #[cfg(windows)]
    match e.raw_os_error() {
        Some(32) | Some(33) => return DocError::Locked,
        Some(5) => return DocError::PermissionDenied,
        Some(39) | Some(112) => return DocError::DiskFull,
        _ => {}
    }
    #[cfg(unix)]
    if e.raw_os_error() == Some(28) {
        return DocError::DiskFull;
    }
    match e.kind() {
        ErrorKind::NotFound => DocError::NotFound,
        ErrorKind::PermissionDenied => DocError::PermissionDenied,
        _ => DocError::Io(e.to_string()),
    }
}

/// Windows reports a replace blocked by another program's handle as "access denied" (5) as often as
/// a sharing violation (32). Probe the target for delete access to tell a lock from a real permission problem.
fn refine_replace_error(path: &Path, e: std::io::Error) -> DocError {
    #[cfg(windows)]
    if matches!(e.raw_os_error(), Some(5) | Some(1175) | Some(1176) | Some(1177)) {
        use std::os::windows::fs::OpenOptionsExt;
        const DELETE: u32 = 0x0001_0000;
        if let Err(probe) = std::fs::OpenOptions::new().access_mode(DELETE).open(path) {
            if matches!(probe.raw_os_error(), Some(32) | Some(33)) {
                return DocError::Locked;
            }
        }
    }
    let _ = path;
    map_io(e)
}

/// Replace an existing file keeping its attributes (Hidden/System), ACL and alternate data streams.
/// The original is always kept at `backup` during the swap (ReplaceFileW may move it away on failure).
#[cfg(windows)]
fn replace_existing(replacement: &Path, target: &Path, backup: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::ReplaceFileW;
    let wide = |p: &Path| p.as_os_str().encode_wide().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (to_w, from_w, bak_w) = (wide(target), wide(replacement), wide(backup));
    // SAFETY: all buffers are NUL-terminated and live for the call; the reserved pointers are null.
    let ok = unsafe { ReplaceFileW(to_w.as_ptr(), from_w.as_ptr(), bak_w.as_ptr(), 0, std::ptr::null(), std::ptr::null()) };
    if ok == 0 {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(())
    }
}

/// After a failed ReplaceFileW (`code` = Win32 error): make sure the original is back at `target`
/// before deleting anything. Always returns the error to report; the original bytes are never
/// destroyed. If the original cannot be restored, the backup and the replacement are both kept and
/// the message names the backup path.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn recover_after_replace_failure(code: u32, target: &Path, backup: &Path, replacement: &Path) -> Result<(), DocError> {
    let mapped = |t: &Path| refine_replace_error(t, std::io::Error::from_raw_os_error(code as i32));
    if code == 1175 {
        // Nothing was moved.
        let _ = std::fs::remove_file(replacement);
        return Err(mapped(target));
    }
    if !target.exists() && backup.exists() {
        if let Err(e) = std::fs::rename(backup, target) {
            eprintln!("markflow: the original could not be restored ({e}); new text at {}", replacement.display());
            return Err(DocError::OriginalKept { backup: backup.display().to_string() });
        }
    }
    if target.exists() {
        let _ = std::fs::remove_file(replacement);
        let _ = std::fs::remove_file(backup);
        Err(mapped(target))
    } else {
        eprintln!("markflow: the original file could not be found after a failed save; new text at {}", replacement.display());
        Err(DocError::OriginalKept { backup: backup.display().to_string() })
    }
}

/// Write `bytes` to `path` atomically: temp file in the same folder, flush + fsync, then replace the
/// target (`ReplaceFileW` on Windows for an existing file, so attributes, ACL and streams survive;
/// rename elsewhere). A symlink is followed and the real target is replaced. On any failure the temp
/// file is removed and the original is untouched. Note: replacing detaches hard links, since the
/// target name then points at a new file.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), DocError> {
    let resolved;
    let path = if std::fs::symlink_metadata(path).map(|m| m.file_type().is_symlink()).unwrap_or(false) {
        resolved = std::fs::canonicalize(path).map_err(map_io)?;
        resolved.as_path()
    } else {
        path
    };
    let parent = match path.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    let existing = std::fs::metadata(path).ok();
    if let Some(m) = &existing {
        if m.permissions().readonly() {
            return Err(DocError::ReadOnly);
        }
    }
    let mut tmp = tempfile::Builder::new().prefix(".markflow-").suffix(".tmp").tempfile_in(parent).map_err(map_io)?;
    tmp.write_all(bytes).map_err(map_io)?;
    tmp.flush().map_err(map_io)?;
    tmp.as_file().sync_all().map_err(map_io)?;
    if let Some(m) = &existing {
        std::fs::set_permissions(tmp.path(), m.permissions()).map_err(map_io)?;
    }
    // Close the handle but keep the guard: dropping the TempPath deletes the temp file on every error path.
    let (file, temp_path) = tmp.into_parts();
    drop(file);
    #[cfg(windows)]
    if existing.is_some() {
        use std::sync::atomic::{AtomicU32, Ordering};
        static N: AtomicU32 = AtomicU32::new(0);
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let nanos = std::time::SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let backup = parent.join(format!(".{name}.markflow-bak-{:x}{:x}{}", nanos, std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
        // Deletion of the temp file is explicit from here on: recovery decides.
        let replacement = temp_path.keep().map_err(|e| map_io(e.error))?;
        return match replace_existing(&replacement, path, &backup) {
            Ok(()) => {
                let _ = std::fs::remove_file(&backup);
                Ok(())
            }
            Err(e) => recover_after_replace_failure(e.raw_os_error().unwrap_or(0) as u32, path, &backup, &replacement),
        };
    }
    temp_path.persist(path).map_err(|e| refine_replace_error(path, e.error))
}

pub fn open(path: &Path) -> Result<LoadedDoc, DocError> {
    open_as(path, None)
}

/// Open `path`; with `forced` the bytes are read as that encoding instead of the detected one.
pub fn open_as(path: &Path, forced: Option<&Enc>) -> Result<LoadedDoc, DocError> {
    let bytes = std::fs::read(path).map_err(map_io)?;
    let mtime = std::fs::metadata(path).and_then(|m| m.modified()).map_err(map_io)?;
    let d = match forced {
        Some(enc) => encoding::decode_as(&bytes, enc)?,
        None => encoding::decode(&bytes)?,
    };
    Ok(LoadedDoc {
        path: path.to_path_buf(),
        text: d.text,
        encoding: d.encoding,
        bom: d.bom,
        eol: d.eol,
        mixed_eol: d.mixed_eol,
        lossy: d.lossy,
        mtime,
        link_only: false,
    })
}

/// F10: with `expected` (ms since the epoch, as `LoadedDoc`/`SaveInfo` report it) the file must still carry that
/// timestamp; a file that is not there goes ahead (a new name, or one deleted, which saving recreates).
pub fn check_unchanged(path: &Path, expected: Option<u64>) -> Result<(), DocError> {
    let Some(expected) = expected else { return Ok(()) };
    let Ok(modified) = std::fs::metadata(path).and_then(|m| m.modified()) else { return Ok(()) };
    let now = modified.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    if now == expected {
        Ok(())
    } else {
        Err(DocError::ChangedOnDisk)
    }
}

pub fn save(path: &Path, text: &str, encoding: &Enc, bom: bool, eol: Eol) -> Result<SaveInfo, DocError> {
    let bytes = encoding::encode(text, encoding, bom, eol)?;
    atomic_write(path, &bytes)?;
    let m = std::fs::metadata(path).map_err(map_io)?;
    Ok(SaveInfo { mtime: m.modified().map_err(map_io)?, size: m.len() })
}

/// Save, then tell the watcher the new state is the app's own and snapshot it in local history.
/// A history failure is logged and never fails the save.
pub fn save_tracked(path: &Path, text: &str, encoding: &Enc, bom: bool, eol: Eol, watch: &Watcher, history: &History) -> Result<SaveInfo, DocError> {
    let info = save(path, text, encoding, bom, eol)?;
    watch.record(path);
    history.record(path, text, encoding, bom, eol);
    Ok(info)
}

/// Open `path` if the webview may name it: a granted file, a file below a granted folder, or (read only, R138) a
/// Markdown file below the folder of an open document, the links of its preview. A granted document's folder then
/// counts as open; a link-only one adds nothing and comes back `link_only`.
pub fn open_granted(grants: &Grants, path: &Path) -> Result<LoadedDoc, DocError> {
    let (_, access) = grants.check_doc_read(path)?;
    let mut doc = open(path)?;
    if access == Access::Granted {
        grants.note_doc(path);
    } else {
        doc.link_only = true;
    }
    Ok(doc)
}

/// Save to `path` if it is granted (a Save as target comes from the dialog, which grants it).
#[allow(clippy::too_many_arguments)]
pub fn save_granted(grants: &Grants, path: &Path, text: &str, encoding: &Enc, bom: bool, eol: Eol, watch: &Watcher, history: &History) -> Result<SaveInfo, DocError> {
    grants.check(path)?;
    let info = save_tracked(path, text, encoding, bom, eol, watch, history)?;
    grants.note_doc(path);
    Ok(info)
}

#[tauri::command]
pub async fn doc_open(app: crate::host::AppHandle, path: PathBuf, watch: tauri::State<'_, Watcher>, grants: tauri::State<'_, Grants>) -> Result<LoadedDoc, DocError> {
    let doc = open_granted(&grants, &path)?;
    watch.record(&path);
    // A link-only document may not have images saved beside it, and its folder is already inside the asset scope
    // of the document that links to it.
    if !doc.link_only {
        crate::doc::image::note_doc(&app, &path);
        crate::commands::grant_asset_dir(&app, &path);
    }
    Ok(doc)
}

/// Read a file again as the encoding the user chose ("Reopen with encoding").
#[tauri::command]
pub async fn doc_reopen(path: PathBuf, encoding: Enc, watch: tauri::State<'_, Watcher>, grants: tauri::State<'_, Grants>) -> Result<LoadedDoc, DocError> {
    let (_, access) = grants.check_doc_read(&path)?;
    let mut doc = open_as(&path, Some(&encoding))?;
    doc.link_only = access == Access::LinkRead;
    watch.record(&path);
    Ok(doc)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn doc_save(
    app: crate::host::AppHandle,
    path: PathBuf,
    text: String,
    encoding: Enc,
    bom: bool,
    eol: Eol,
    expected_mtime: Option<u64>,
    auto: Option<bool>,
    watch: tauri::State<'_, Watcher>,
    history: tauri::State<'_, History>,
    grants: tauri::State<'_, Grants>,
) -> Result<SaveInfo, DocError> {
    // The grant first: an ungranted path is never probed (R131).
    grants.check(&path)?;
    check_unchanged(&path, expected_mtime)?;
    let info = save_granted(&grants, &path, &text, &encoding, bom, eol, &watch, &history)?;
    if auto == Some(true) {
        history.thin(&path);
    }
    crate::doc::image::note_doc(&app, &path);
    crate::commands::grant_asset_dir(&app, &path);
    Ok(info)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::time::Duration;

    #[test]
    fn a_history_failure_does_not_fail_the_save() {
        let d = tempfile::tempdir().unwrap();
        let blocker = d.path().join("history");
        std::fs::write(&blocker, "not a folder").unwrap();
        let f = d.path().join("a.md");
        let watch = Watcher::new(Duration::from_millis(50), Arc::new(|_| {}));
        let info = save_tracked(&f, "hello", &Enc::Utf8, false, Eol::Lf, &watch, &History::new(blocker)).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "hello");
        assert_eq!(info.size, 5);
    }

    #[test]
    fn reopening_with_an_encoding_decodes_the_same_bytes_differently() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("a.md");
        std::fs::write(&f, [b'c', b'a', b'f', 0xe9, b'\r', b'\n']).unwrap();
        let detected = open(&f).unwrap();
        assert_eq!(detected.text, "caf\u{e9}\n");
        let as_utf8 = open_as(&f, Some(&Enc::Utf8)).unwrap();
        assert_eq!(as_utf8.encoding, Enc::Utf8);
        assert!(as_utf8.lossy && as_utf8.text.contains('\u{FFFD}'));
        let as_latin = open_as(&f, Some(&Enc::Windows1252)).unwrap();
        assert_eq!((as_latin.text.as_str(), as_latin.eol, as_latin.lossy), ("caf\u{e9}\n", Eol::Crlf, false));
        // Nothing was written: the file is exactly as it was.
        assert_eq!(std::fs::read(&f).unwrap(), [b'c', b'a', b'f', 0xe9, b'\r', b'\n']);
    }

    #[test]
    fn open_and_save_take_only_granted_paths() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().canonicalize().unwrap();
        let (granted, other) = (dir.join("granted.md"), dir.join("key.pem"));
        std::fs::write(&granted, "mine").unwrap();
        std::fs::write(&other, "secret").unwrap();
        let g = Grants::default();
        let watch = Watcher::new(Duration::from_millis(50), Arc::new(|_| {}));
        let h = History::new(d.path().join("history"));
        assert_eq!(open_granted(&g, &granted).unwrap_err(), DocError::PathNotGranted);
        assert_eq!(save_granted(&g, &granted, "x", &Enc::Utf8, false, Eol::Lf, &watch, &h).unwrap_err(), DocError::PathNotGranted);
        assert_eq!(std::fs::read_to_string(&granted).unwrap(), "mine", "a refused save writes nothing");
        g.grant_file(&granted);
        assert_eq!(open_granted(&g, &granted).unwrap().text, "mine");
        save_granted(&g, &granted, "saved", &Enc::Utf8, false, Eol::Lf, &watch, &h).unwrap();
        // Opening a document does not open the non-documents beside it, for reading or writing.
        assert_eq!(open_granted(&g, &other).unwrap_err(), DocError::PathNotGranted);
        assert_eq!(save_granted(&g, &other, "x", &Enc::Utf8, false, Eol::Lf, &watch, &h).unwrap_err(), DocError::PathNotGranted);
        assert_eq!(std::fs::read_to_string(&other).unwrap(), "secret");
        // Save as to a name the dialog returned.
        let new = dir.join("copy.md");
        assert_eq!(save_granted(&g, &new, "c", &Enc::Utf8, false, Eol::Lf, &watch, &h).unwrap_err(), DocError::PathNotGranted);
        g.grant_file(&new);
        save_granted(&g, &new, "c", &Enc::Utf8, false, Eol::Lf, &watch, &h).unwrap();
        assert_eq!(std::fs::read_to_string(&new).unwrap(), "c");
    }

    #[test]
    fn a_link_opened_document_is_read_only_and_never_promoted() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().canonicalize().unwrap();
        let notes = dir.join("notes");
        std::fs::create_dir(&notes).unwrap();
        let (doc, linked, txt) = (notes.join("doc.md"), notes.join("linked.md"), notes.join("passwords.txt"));
        std::fs::write(&doc, "[l](linked.md)").unwrap();
        std::fs::write(&linked, "linked").unwrap();
        std::fs::write(&txt, "secret").unwrap();
        let g = Grants::default();
        let watch = Watcher::new(Duration::from_millis(50), Arc::new(|_| {}));
        let h = History::new(d.path().join("history"));
        g.grant_file(&doc);
        assert!(!open_granted(&g, &doc).unwrap().link_only);
        let l = open_granted(&g, &linked).unwrap();
        assert_eq!((l.text.as_str(), l.link_only), ("linked", true));
        // Reading it did not promote it: saving it is refused and writes nothing.
        assert_eq!(save_granted(&g, &linked, "x", &Enc::Utf8, false, Eol::Lf, &watch, &h).unwrap_err(), DocError::PathNotGranted);
        assert_eq!(std::fs::read_to_string(&linked).unwrap(), "linked");
        assert!(open_granted(&g, &linked).unwrap().link_only, "a second open is still link-only");
        // A text file is not a link target.
        assert_eq!(open_granted(&g, &txt).unwrap_err(), DocError::PathNotGranted);
        // Save as through the dialog grants the chosen path; then it saves.
        g.grant_file(&linked);
        save_granted(&g, &linked, "saved", &Enc::Utf8, false, Eol::Lf, &watch, &h).unwrap();
        assert!(!open_granted(&g, &linked).unwrap().link_only);
    }

    /// F10: a save that names the timestamp it expects is refused, writing nothing, when the file changed since.
    #[test]
    fn a_save_with_a_stale_timestamp_is_refused_and_writes_nothing() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("a.md");
        std::fs::write(&f, "loaded").unwrap();
        let loaded = open(&f).unwrap();
        let ms = |t: SystemTime| t.duration_since(UNIX_EPOCH).unwrap().as_millis() as u64;
        // Another program writes the file; its timestamp moves on.
        std::fs::write(&f, "theirs").unwrap();
        let later = std::fs::metadata(&f).unwrap().modified().unwrap() + Duration::from_secs(5);
        std::fs::File::options().write(true).open(&f).unwrap().set_modified(later).unwrap();
        assert_eq!(check_unchanged(&f, Some(ms(loaded.mtime))), Err(DocError::ChangedOnDisk));
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "theirs");
        // The current timestamp, no timestamp, or a file that is not there (yet or any more) go ahead.
        assert_eq!(check_unchanged(&f, Some(ms(later))), Ok(()));
        assert_eq!(check_unchanged(&f, None), Ok(()));
        assert_eq!(check_unchanged(&d.path().join("new.md"), Some(1)), Ok(()));
        assert_eq!(serde_json::to_value(DocError::ChangedOnDisk).unwrap()["kind"], "ChangedOnDisk");
    }

    #[test]
    fn a_save_records_one_history_snapshot() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("a.md");
        let h = History::new(d.path().join("history"));
        let watch = Watcher::new(Duration::from_millis(50), Arc::new(|_| {}));
        save_tracked(&f, "v1", &Enc::Utf8, false, Eol::Lf, &watch, &h).unwrap();
        let list = h.list(&f);
        assert_eq!(list.len(), 1);
        assert_eq!(h.read(&list[0].id).unwrap().text, "v1");
    }
}

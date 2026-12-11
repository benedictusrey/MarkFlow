//! Document open/save: encoding-aware, atomic, never loses the original on failure.
use super::encoding::{self, Enc, Eol};
use crate::error::DocError;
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
    #[serde(serialize_with = "ms_since_epoch")]
    pub mtime: SystemTime,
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
    if e.raw_os_error() == Some(5) {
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

/// Write `bytes` to `path` atomically: temp file in the same folder, flush + fsync, copy the
/// original's permissions, then replace the target. On any failure the temp file is removed and the
/// original is untouched.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), DocError> {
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
    if let Some(m) = existing {
        std::fs::set_permissions(tmp.path(), m.permissions()).map_err(map_io)?;
    }
    // On failure the returned PersistError owns the temp file; dropping it deletes the file.
    tmp.persist(path).map_err(|e| refine_replace_error(path, e.error))?;
    Ok(())
}

pub fn open(path: &Path) -> Result<LoadedDoc, DocError> {
    let bytes = std::fs::read(path).map_err(map_io)?;
    let mtime = std::fs::metadata(path).and_then(|m| m.modified()).map_err(map_io)?;
    let d = encoding::decode(&bytes)?;
    Ok(LoadedDoc {
        path: path.to_path_buf(),
        text: d.text,
        encoding: d.encoding,
        bom: d.bom,
        eol: d.eol,
        mixed_eol: d.mixed_eol,
        mtime,
    })
}

pub fn save(path: &Path, text: &str, encoding: &Enc, bom: bool, eol: Eol) -> Result<SaveInfo, DocError> {
    let bytes = encoding::encode(text, encoding, bom, eol)?;
    atomic_write(path, &bytes)?;
    let m = std::fs::metadata(path).map_err(map_io)?;
    Ok(SaveInfo { mtime: m.modified().map_err(map_io)?, size: m.len() })
}

#[tauri::command]
pub async fn doc_open(path: PathBuf) -> Result<LoadedDoc, DocError> {
    open(&path)
}

#[tauri::command]
pub async fn doc_save(path: PathBuf, text: String, encoding: Enc, bom: bool, eol: Eol) -> Result<SaveInfo, DocError> {
    save(&path, &text, &encoding, bom, eol)
}

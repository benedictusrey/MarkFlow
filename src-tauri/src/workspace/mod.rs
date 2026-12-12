//! The opened folder: a lazy tree, a quick-open index, folder search and the file operations of the Explorer.
//! Every command works from the root that `workspace_open` recorded and refuses any path that resolves outside it.
pub mod complete;
pub mod confine;
pub mod index;
pub mod ops;
pub mod search;
pub mod watch;

use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::Mutex;

/// A failure the Explorer, search or quick open reports. Serializes as `{ kind, message }`.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum WsError {
    #[error("No folder is open.")]
    NoFolder,
    #[error("That path is outside the open folder.")]
    Outside,
    #[error("{0}")]
    InvalidName(String),
    #[error("Something with that name already exists.")]
    Exists,
    #[error("The file or folder no longer exists.")]
    NotFound,
    #[error("{0}")]
    BadPattern(String),
    #[error("{0}")]
    Io(String),
    /// The folder did not come from a dialog, a drop, the command line or the recent list (R131).
    #[error("MarkFlow has not been given access to that folder.")]
    PathNotGranted,
}

impl From<crate::grants::PathNotGranted> for WsError {
    fn from(_: crate::grants::PathNotGranted) -> Self {
        WsError::PathNotGranted
    }
}

impl WsError {
    pub fn kind(&self) -> &'static str {
        match self {
            WsError::NoFolder => "NoFolder",
            WsError::Outside => "Outside",
            WsError::InvalidName(_) => "InvalidName",
            WsError::Exists => "Exists",
            WsError::NotFound => "NotFound",
            WsError::BadPattern(_) => "BadPattern",
            WsError::Io(_) => "Io",
            WsError::PathNotGranted => "PathNotGranted",
        }
    }
}

impl From<std::io::Error> for WsError {
    fn from(e: std::io::Error) -> Self {
        match e.kind() {
            std::io::ErrorKind::NotFound => WsError::NotFound,
            std::io::ErrorKind::AlreadyExists => WsError::Exists,
            _ => WsError::Io(e.to_string()),
        }
    }
}

impl Serialize for WsError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut st = s.serialize_struct("WsError", 2)?;
        st.serialize_field("kind", self.kind())?;
        st.serialize_field("message", &self.to_string())?;
        st.end()
    }
}

/// Managed state: the canonical root, the root watcher and the id of the newest search.
#[derive(Default)]
pub struct Workspace {
    pub root: Mutex<Option<PathBuf>>,
    pub search_gen: std::sync::Arc<AtomicU64>,
    pub watcher: Mutex<Option<watch::RootWatcher>>,
}

impl Workspace {
    pub fn root(&self) -> Result<PathBuf, WsError> {
        self.root.lock().ok().and_then(|r| r.clone()).ok_or(WsError::NoFolder)
    }

    /// The root, refused unless it is (still) below a granted folder. `workspace_open` only records a granted
    /// root; this repeats the check for every command that works inside it.
    pub fn granted_root(&self, grants: &crate::grants::Grants) -> Result<PathBuf, WsError> {
        let root = self.root()?;
        grants.check(&root)?;
        Ok(root)
    }
}

/// A path the page names for a workspace command, made comparable with the canonical root. A relative path is kept
/// (it is joined to the root). An absolute one must first pass the lexical filter (a granted drive or share; nothing
/// is read before that), then is canonicalised, so `Z:\proj\a.md` on a mapped or SUBST drive meets the root as
/// `\\server\share\proj\a.md` (N1). Confinement to the root is still checked by `confine::existing_inside`.
pub fn from_page(grants: &crate::grants::Grants, path: PathBuf) -> Result<PathBuf, WsError> {
    from_page_with(grants, path, &crate::grants::RealFs)
}

pub fn from_page_with(grants: &crate::grants::Grants, path: PathBuf, fs: &dyn crate::grants::Fs) -> Result<PathBuf, WsError> {
    if !path.is_absolute() {
        return Ok(path);
    }
    if !grants.plausible(&path) {
        return Err(WsError::Outside);
    }
    crate::grants::resolve_with(&path, fs).ok_or(WsError::NotFound)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::grants::testfs::NoFs;
    use crate::grants::Grants;

    #[test]
    fn a_page_path_is_filtered_before_it_is_read() {
        let d = tempfile::tempdir().unwrap();
        let r = confine::simplify(&d.path().canonicalize().unwrap());
        let g = Grants::default();
        g.grant_root(&r);
        assert_eq!(from_page_with(&g, PathBuf::from("sub/a.md"), &NoFs), Ok(PathBuf::from("sub/a.md")));
        #[cfg(windows)]
        for bad in [r"\\attacker.example\s\a.md", r"\\.\pipe\x", r"Y:\a.md"] {
            assert_eq!(from_page_with(&g, PathBuf::from(bad), &NoFs), Err(WsError::Outside), "{bad}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_mapped_drive_path_meets_the_canonical_root() {
        use crate::grants::testfs::MapFs;
        use crate::grants::{lexical_prefix, Fs};
        use std::path::Path;
        let d = tempfile::tempdir().unwrap();
        let real = d.path().canonicalize().unwrap();
        std::fs::create_dir(real.join("proj")).unwrap();
        std::fs::write(real.join("proj").join("a.md"), "a").unwrap();
        let fs = MapFs { real };
        let g = Grants::default();
        g.grant_root_with(Path::new(r"Z:\proj"), &fs);
        // The root the workspace keeps is canonical; the page names files by the drive letter.
        let root = fs.canonicalize(Path::new(r"Z:\proj")).unwrap();
        let p = from_page_with(&g, PathBuf::from(r"Z:\proj\a.md"), &fs).unwrap();
        assert_eq!(p, PathBuf::from(r"\\server\share\proj\a.md"));
        assert_eq!(lexical_prefix(&p), lexical_prefix(&root));
        assert!(confine::inside(&confine::simplify(&root), &p));
    }
}

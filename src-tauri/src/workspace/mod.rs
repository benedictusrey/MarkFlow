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

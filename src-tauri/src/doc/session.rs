//! The documents that were open last time: `<config>/MarkFlow/session.json`. Paths only, never text (unsaved work is
//! `recovery.rs`). Written by the page for paths it was granted; reading it back grants them again, as the recent list does.
use crate::error::SettingsError;
use crate::grants::Grants;
use crate::settings::{OnStart, SettingsState};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const MAX_FILES: usize = 100;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Open {
    pub path: PathBuf,
    #[serde(default)]
    pub pinned: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Session {
    pub files: Vec<Open>,
    /// The document that was on screen.
    pub active: Option<PathBuf>,
    pub folder: Option<PathBuf>,
}

fn file(dir: &Path) -> PathBuf {
    dir.join("session.json")
}

pub fn save(dir: &Path, grants: &Grants, mut s: Session) -> Result<(), SettingsError> {
    s.files.retain(|f| grants.check(&f.path).is_ok());
    s.files.truncate(MAX_FILES);
    s.folder = s.folder.filter(|f| grants.check(f).is_ok());
    s.active = s.active.filter(|a| s.files.iter().any(|f| &f.path == a));
    std::fs::create_dir_all(dir)?;
    super::io::atomic_write(&file(dir), serde_json::to_string_pretty(&s)?.as_bytes())?;
    Ok(())
}

/// What is still there; a missing or unreadable file is an empty session.
pub fn load(dir: &Path, grants: &Grants) -> Session {
    let mut s: Session = std::fs::read_to_string(file(dir)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    s.files.truncate(MAX_FILES);
    s.files.retain(|f| f.path.is_file());
    s.folder = s.folder.filter(|f| f.is_dir());
    for f in &s.files {
        grants.grant_file(&f.path);
    }
    if let Some(f) = &s.folder {
        grants.grant_root(f);
    }
    s
}

/// Off the main thread: a file on a network share that is away takes seconds to answer.
#[tauri::command(async)]
pub fn session_get(state: tauri::State<'_, SettingsState>, grants: tauri::State<'_, Grants>) -> Session {
    match crate::settings::load(&state.dir) {
        Ok(s) if s.general.on_start == OnStart::Empty => Session::default(),
        _ => load(&state.dir, &grants),
    }
}

#[tauri::command(async)]
pub fn session_set(state: tauri::State<'_, SettingsState>, grants: tauri::State<'_, Grants>, session: Session) -> Result<(), SettingsError> {
    save(&state.dir, &grants, session)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open(p: &Path) -> Open {
        Open { path: p.to_path_buf(), pinned: false }
    }

    #[test]
    fn only_granted_paths_are_written_and_what_is_gone_is_dropped() {
        let d = tempfile::tempdir().unwrap();
        let (a, b, secret) = (d.path().join("a.md"), d.path().join("b.md"), d.path().join("secret.md"));
        for p in [&a, &b, &secret] {
            std::fs::write(p, "x").unwrap();
        }
        let g = Grants::default();
        g.grant_file(&a);
        g.grant_file(&b);
        let s = Session { files: vec![Open { path: b.clone(), pinned: true }, open(&secret), open(&a)], active: Some(a.clone()), folder: Some(d.path().into()) };
        save(d.path(), &g, s).unwrap();
        std::fs::remove_file(&b).unwrap();
        let fresh = Grants::default();
        let got = load(d.path(), &fresh);
        assert_eq!(got, Session { files: vec![open(&a)], active: Some(a.clone()), folder: None });
        assert!(fresh.check(&a).is_ok(), "a restored file can be opened");
        assert!(fresh.check(&secret).is_err());
    }

    #[test]
    fn a_damaged_file_is_an_empty_session() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(file(d.path()), "{ not json").unwrap();
        assert_eq!(load(d.path(), &Grants::default()), Session::default());
    }
}

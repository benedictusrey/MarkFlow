//! Recent files and folders: `<config>/MarkFlow/recent.json`, pinned entries first, then most recent.
use crate::error::SettingsError;
use crate::grants::Grants;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_FILES: usize = 20;
pub const MAX_FOLDERS: usize = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    File,
    Folder,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stored {
    path: PathBuf,
    #[serde(default)]
    pinned: bool,
    #[serde(default)]
    last_opened: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Store {
    #[serde(default)]
    files: Vec<Stored>,
    #[serde(default)]
    folders: Vec<Stored>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub path: PathBuf,
    pub pinned: bool,
    /// Milliseconds since the Unix epoch.
    pub last_opened: u64,
    pub exists: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Recent {
    pub files: Vec<Entry>,
    pub folders: Vec<Entry>,
}

pub struct RecentState {
    pub dir: PathBuf,
    pub lock: Mutex<()>,
}

fn file_path(dir: &Path) -> PathBuf {
    dir.join("recent.json")
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Windows paths compare case-insensitively.
fn same(a: &Path, b: &Path) -> bool {
    if cfg!(windows) {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    } else {
        a == b
    }
}

fn sort_and_cap(list: &mut Vec<Stored>, cap: usize) {
    // Stable sort: pinned first, then newest first.
    list.sort_by(|a, b| b.pinned.cmp(&a.pinned).then(b.last_opened.cmp(&a.last_opened)));
    list.truncate(cap);
}

fn load(dir: &Path) -> Store {
    // A missing or corrupt file starts empty; the next write replaces it.
    std::fs::read_to_string(file_path(dir)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save(dir: &Path, store: &Store) -> Result<(), SettingsError> {
    std::fs::create_dir_all(dir)?;
    super::io::atomic_write(&file_path(dir), serde_json::to_string_pretty(store)?.as_bytes())?;
    Ok(())
}

fn list_of(items: &[Stored]) -> Vec<Entry> {
    let mut sorted = items.to_vec();
    sort_and_cap(&mut sorted, usize::MAX);
    sorted
        .into_iter()
        .map(|s| Entry { exists: s.path.exists(), path: s.path, pinned: s.pinned, last_opened: s.last_opened })
        .collect()
}

pub fn list(dir: &Path) -> Recent {
    let store = load(dir);
    Recent { files: list_of(&store.files), folders: list_of(&store.folders) }
}

pub fn add_at(dir: &Path, path: &Path, kind: Kind, now: u64) -> Result<(), SettingsError> {
    let mut store = load(dir);
    let (items, cap) = match kind {
        Kind::File => (&mut store.files, MAX_FILES),
        Kind::Folder => (&mut store.folders, MAX_FOLDERS),
    };
    let pinned = items.iter().find(|s| same(&s.path, path)).map(|s| s.pinned).unwrap_or(false);
    items.retain(|s| !same(&s.path, path));
    items.push(Stored { path: path.to_path_buf(), pinned, last_opened: now });
    sort_and_cap(items, cap);
    save(dir, &store)
}

pub fn pin(dir: &Path, path: &Path, pinned: bool) -> Result<(), SettingsError> {
    let mut store = load(dir);
    for s in store.files.iter_mut().chain(store.folders.iter_mut()) {
        if same(&s.path, path) {
            s.pinned = pinned;
        }
    }
    save(dir, &store)
}

pub fn remove(dir: &Path, path: &Path) -> Result<(), SettingsError> {
    let mut store = load(dir);
    store.files.retain(|s| !same(&s.path, path));
    store.folders.retain(|s| !same(&s.path, path));
    save(dir, &store)
}

/// Record a successful open or save. Failure to record never blocks the user's work.
pub fn touch(dir: &Path, path: &Path, kind: Kind) {
    let _ = add_at(dir, path, kind, now_ms());
}

/// The recent list, read from Rust storage, is a grant origin (R131): its files and folders may be opened again.
pub fn list_granted(dir: &Path, grants: &Grants) -> Recent {
    let r = list(dir);
    for e in &r.files {
        grants.grant_file(&e.path);
    }
    for e in &r.folders {
        grants.grant_root(&e.path);
    }
    r
}

/// Only what is already granted may be added: otherwise the list would launder any path into a grant.
pub fn add_granted(dir: &Path, grants: &Grants, path: &Path, kind: Kind, now: u64) -> Result<(), SettingsError> {
    grants.check(path).map_err(|e| SettingsError::State(e.to_string()))?;
    add_at(dir, path, kind, now)
}

#[tauri::command]
pub fn recent_list(state: tauri::State<'_, RecentState>, grants: tauri::State<'_, Grants>) -> Recent {
    let _g = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    list_granted(&state.dir, &grants)
}

#[tauri::command]
pub fn recent_add(state: tauri::State<'_, RecentState>, grants: tauri::State<'_, Grants>, path: PathBuf, kind: Kind) -> Result<(), SettingsError> {
    let _g = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    let r = add_granted(&state.dir, &grants, &path, kind, now_ms());
    crate::platform::jumplist::refresh(state.dir.clone());
    r
}

#[tauri::command]
pub fn recent_pin(state: tauri::State<'_, RecentState>, path: PathBuf, pinned: bool) -> Result<(), SettingsError> {
    let _g = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    let r = pin(&state.dir, &path, pinned);
    crate::platform::jumplist::refresh(state.dir.clone());
    r
}

#[tauri::command]
pub fn recent_remove(state: tauri::State<'_, RecentState>, path: PathBuf) -> Result<(), SettingsError> {
    let _g = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    let r = remove(&state.dir, &path);
    crate::platform::jumplist::refresh(state.dir.clone());
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(n: usize) -> PathBuf {
        PathBuf::from(format!("C:/docs/file{n}.md"))
    }

    #[test]
    fn caps_files_at_20_and_folders_at_10() {
        let d = tempfile::tempdir().unwrap();
        for i in 0..25 {
            add_at(d.path(), &p(i), Kind::File, 1000 + i as u64).unwrap();
        }
        for i in 0..14 {
            add_at(d.path(), &p(i), Kind::Folder, 1000 + i as u64).unwrap();
        }
        let r = list(d.path());
        assert_eq!(r.files.len(), 20);
        assert_eq!(r.folders.len(), 10);
        assert_eq!(r.files[0].path, p(24));
        assert_eq!(r.folders[0].path, p(13));
    }

    #[test]
    fn pinned_first_then_most_recent_and_pins_survive_the_cap() {
        let d = tempfile::tempdir().unwrap();
        add_at(d.path(), &p(0), Kind::File, 1).unwrap();
        pin(d.path(), &p(0), true).unwrap();
        for i in 1..=25 {
            add_at(d.path(), &p(i), Kind::File, 100 + i as u64).unwrap();
        }
        let r = list(d.path());
        assert_eq!(r.files.len(), 20);
        assert_eq!(r.files[0].path, p(0));
        assert!(r.files[0].pinned);
        assert_eq!(r.files[1].path, p(25));
        assert!(!r.files[1].pinned);
    }

    #[test]
    fn corrupt_file_starts_empty_and_recovers() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(file_path(d.path()), "{ not json").unwrap();
        assert_eq!(list(d.path()), Recent::default());
        add_at(d.path(), &p(1), Kind::File, 5).unwrap();
        assert_eq!(list(d.path()).files.len(), 1);
    }

    #[test]
    fn re_adding_dedupes_refreshes_time_and_keeps_pin() {
        let d = tempfile::tempdir().unwrap();
        add_at(d.path(), &p(1), Kind::File, 10).unwrap();
        add_at(d.path(), &p(2), Kind::File, 20).unwrap();
        pin(d.path(), &p(1), true).unwrap();
        add_at(d.path(), &p(1), Kind::File, 30).unwrap();
        let r = list(d.path());
        assert_eq!(r.files.len(), 2);
        assert_eq!(r.files[0].path, p(1));
        assert_eq!(r.files[0].last_opened, 30);
        assert!(r.files[0].pinned);
    }

    #[test]
    fn remove_drops_the_entry_and_reports_existence() {
        let d = tempfile::tempdir().unwrap();
        let real = d.path().join("real.md");
        std::fs::write(&real, "x").unwrap();
        add_at(d.path(), &real, Kind::File, 1).unwrap();
        add_at(d.path(), &p(9), Kind::File, 2).unwrap();
        let r = list(d.path());
        assert!(!r.files[0].exists);
        assert!(r.files[1].exists);
        remove(d.path(), &p(9)).unwrap();
        assert_eq!(list(d.path()).files.len(), 1);
    }

    #[test]
    fn listed_entries_are_granted_and_only_granted_paths_are_added() {
        let store = tempfile::tempdir().unwrap();
        let d = tempfile::tempdir().unwrap();
        let (f, other, folder) = (d.path().join("a.md"), d.path().join("b.md"), d.path().join("notes"));
        std::fs::write(&f, "a").unwrap();
        std::fs::write(&other, "b").unwrap();
        std::fs::create_dir(&folder).unwrap();
        let g = Grants::default();
        assert!(add_granted(store.path(), &g, &other, Kind::File, 1).is_err());
        assert!(list(store.path()).files.is_empty(), "nothing laundered into the list");
        add_at(store.path(), &f, Kind::File, 1).unwrap();
        add_at(store.path(), &folder, Kind::Folder, 1).unwrap();
        let fresh = Grants::default();
        list_granted(store.path(), &fresh);
        assert!(fresh.check(&f).is_ok());
        assert!(fresh.check(&folder.join("x.md")).is_ok());
        assert!(fresh.check(&other).is_err());
        assert!(add_granted(store.path(), &fresh, &f, Kind::File, 2).is_ok());
    }

    #[test]
    fn a_link_opened_document_cannot_be_laundered_into_the_list() {
        let store = tempfile::tempdir().unwrap();
        let d = tempfile::tempdir().unwrap();
        let (doc, linked) = (d.path().join("doc.md"), d.path().join("linked.md"));
        std::fs::write(&doc, "d").unwrap();
        std::fs::write(&linked, "l").unwrap();
        let g = Grants::default();
        g.grant_file(&doc);
        g.note_doc(&doc);
        assert!(g.check_read(&linked).is_ok(), "readable through the link rule");
        assert!(add_granted(store.path(), &g, &linked, Kind::File, 1).is_err());
        assert!(list(store.path()).files.is_empty());
    }

}

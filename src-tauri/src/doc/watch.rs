//! External change detection. Each open file's folder is watched (non-recursive, since an atomic
//! replace swaps the file itself) and events are filtered to the open files. A change whose current
//! (mtime, size) equals what the app last wrote or loaded is the app's own and is not reported.
use notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_full::{new_debouncer, DebounceEventResult, Debouncer, RecommendedCache};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ChangeKind {
    Modified,
    Deleted,
}

/// Payload of the `doc://changed` event.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Change {
    pub path: String,
    pub kind: ChangeKind,
}

pub const CHANGED_EVENT: &str = "doc://changed";

/// (mtime in ms, size). `None` in the state map means "known to be missing".
type Stamp = (u64, u64);

fn stamp(path: &Path) -> Option<Stamp> {
    let m = std::fs::metadata(path).ok()?;
    let ms = m.modified().ok()?.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    Some((ms, m.len()))
}

/// Windows paths are case-insensitive and take both separators.
fn key(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/").to_lowercase()
}

#[derive(Default)]
struct Shared {
    /// Watched files by key.
    files: Mutex<HashMap<String, PathBuf>>,
    /// The last state of each watched file that the app has accounted for.
    known: Mutex<HashMap<String, Option<Stamp>>>,
}

impl Shared {
    /// Called for every path an event mentions: report it unless it matches what is already known.
    fn check(&self, event_path: &Path, emit: &dyn Fn(Change)) {
        let k = key(event_path);
        let Some(path) = self.files.lock().ok().and_then(|f| f.get(&k).cloned()) else { return };
        let now = stamp(&path);
        let changed = {
            let Ok(mut known) = self.known.lock() else { return };
            if known.get(&k) == Some(&now) {
                false
            } else {
                known.insert(k, now);
                true
            }
        };
        if changed {
            emit(Change { path: path.to_string_lossy().into_owned(), kind: if now.is_some() { ChangeKind::Modified } else { ChangeKind::Deleted } });
        }
    }
}

type Deb = Debouncer<RecommendedWatcher, RecommendedCache>;

pub struct Watcher {
    shared: Arc<Shared>,
    emit: Arc<dyn Fn(Change) + Send + Sync>,
    debounce: Duration,
    deb: Mutex<Option<Deb>>,
    folders: Mutex<HashSet<PathBuf>>,
}

impl Watcher {
    pub fn new(debounce: Duration, emit: Arc<dyn Fn(Change) + Send + Sync>) -> Self {
        Watcher { shared: Arc::default(), emit, debounce, deb: Mutex::new(None), folders: Mutex::new(HashSet::new()) }
    }

    /// Note the file's current state as the app's own (it just wrote or loaded it).
    pub fn record(&self, path: &Path) {
        if let Ok(mut known) = self.shared.known.lock() {
            known.insert(key(path), stamp(path));
        }
    }

    /// Replace the watched set.
    pub fn set(&self, paths: Vec<PathBuf>) -> Result<(), String> {
        {
            let mut files = self.shared.files.lock().map_err(|e| e.to_string())?;
            let mut known = self.shared.known.lock().map_err(|e| e.to_string())?;
            files.clear();
            for p in &paths {
                let k = key(p);
                // A file never loaded or saved through the app starts out as it is now.
                known.entry(k.clone()).or_insert_with(|| stamp(p));
                files.insert(k, p.clone());
            }
            known.retain(|k, _| files.contains_key(k));
        }
        let wanted: HashSet<PathBuf> = paths
            .iter()
            .filter_map(|p| p.parent().map(|d| if d.as_os_str().is_empty() { PathBuf::from(".") } else { d.to_path_buf() }))
            .collect();
        let mut deb = self.deb.lock().map_err(|e| e.to_string())?;
        if wanted.is_empty() && deb.is_none() {
            return Ok(());
        }
        if deb.is_none() {
            let (shared, emit) = (self.shared.clone(), self.emit.clone());
            let d = new_debouncer(self.debounce, None, move |res: DebounceEventResult| {
                if let Ok(events) = res {
                    for ev in events {
                        for p in &ev.event.paths {
                            shared.check(p, &*emit);
                        }
                    }
                }
            })
            .map_err(|e| e.to_string())?;
            *deb = Some(d);
        }
        let d = deb.as_mut().expect("debouncer was just created");
        let mut folders = self.folders.lock().map_err(|e| e.to_string())?;
        for gone in folders.difference(&wanted).cloned().collect::<Vec<_>>() {
            let _ = d.unwatch(&gone);
            folders.remove(&gone);
        }
        for new in wanted.difference(&folders.clone()) {
            // A folder that vanished is not an error: its files report as deleted on the next check.
            if d.watch(new, RecursiveMode::NonRecursive).is_ok() {
                folders.insert(new.clone());
            }
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn watch_set(paths: Vec<PathBuf>, watcher: tauri::State<'_, Watcher>, grants: tauri::State<'_, crate::grants::Grants>) -> Result<(), String> {
    watcher.set(granted_only(paths, &grants))
}

/// Only granted files, and link-only documents (read, R138), are watched (R131); an ungranted one is left out so the others are still watched.
pub fn granted_only(paths: Vec<PathBuf>, grants: &crate::grants::Grants) -> Vec<PathBuf> {
    paths.into_iter().filter(|p| grants.check_read(p).is_ok()).collect()
}


#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    fn watcher() -> (Watcher, mpsc::Receiver<Change>) {
        let (tx, rx) = mpsc::channel();
        let tx = std::sync::Mutex::new(tx);
        let w = Watcher::new(Duration::from_millis(50), std::sync::Arc::new(move |c| {
            let _ = tx.lock().unwrap().send(c);
        }));
        (w, rx)
    }

    #[test]
    fn emits_modified_for_an_external_write() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("a.md");
        std::fs::write(&f, "one").unwrap();
        let (w, rx) = watcher();
        w.set(vec![f.clone()]).unwrap();
        std::fs::write(&f, "two, longer").unwrap();
        let c = rx.recv_timeout(Duration::from_secs(5)).expect("a change event");
        assert_eq!(c.kind, ChangeKind::Modified);
        assert!(c.path.ends_with("a.md"));
    }

    #[test]
    fn emits_deleted_when_the_file_is_removed() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("a.md");
        std::fs::write(&f, "one").unwrap();
        let (w, rx) = watcher();
        w.set(vec![f.clone()]).unwrap();
        std::fs::remove_file(&f).unwrap();
        let c = rx.recv_timeout(Duration::from_secs(5)).expect("a change event");
        assert_eq!(c.kind, ChangeKind::Deleted);
    }

    #[test]
    fn suppresses_the_apps_own_save_but_not_a_later_external_write() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("a.md");
        std::fs::write(&f, "one").unwrap();
        let (w, rx) = watcher();
        w.set(vec![f.clone()]).unwrap();
        crate::doc::io::atomic_write(&f, b"saved by the app").unwrap();
        w.record(&f);
        assert!(rx.recv_timeout(Duration::from_millis(900)).is_err(), "own save must not raise an event");
        std::fs::write(&f, "someone else wrote this").unwrap();
        assert_eq!(rx.recv_timeout(Duration::from_secs(5)).expect("event").kind, ChangeKind::Modified);
    }

    #[test]
    fn ignores_other_files_in_the_same_folder_and_unwatched_paths() {
        let d = tempfile::tempdir().unwrap();
        let (f, other) = (d.path().join("a.md"), d.path().join("b.md"));
        std::fs::write(&f, "one").unwrap();
        std::fs::write(&other, "one").unwrap();
        let (w, rx) = watcher();
        w.set(vec![f.clone()]).unwrap();
        std::fs::write(&other, "changed").unwrap();
        assert!(rx.recv_timeout(Duration::from_millis(900)).is_err());
        w.set(vec![]).unwrap();
        std::fs::write(&f, "changed too").unwrap();
        assert!(rx.recv_timeout(Duration::from_millis(900)).is_err());
    }
}

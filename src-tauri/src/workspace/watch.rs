//! A recursive watcher on the opened root: changes arrive as the folders they happened in, debounced by 200 ms.
use notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_full::{new_debouncer, DebounceEventResult, Debouncer, RecommendedCache};
use std::collections::BTreeSet;
use std::path::Path;
use std::time::Duration;

pub const CHANGED_EVENT: &str = "workspace://changed";
pub const DEBOUNCE: Duration = Duration::from_millis(200);

pub struct RootWatcher {
    _deb: Debouncer<RecommendedWatcher, RecommendedCache>,
}

/// True when a path has a dot-named part below `root` (those are never shown, so their changes are not news).
fn hidden_below(root: &Path, p: &Path) -> bool {
    p.strip_prefix(root).is_ok_and(|rel| rel.components().any(|c| c.as_os_str().to_string_lossy().starts_with('.')))
}

impl RootWatcher {
    pub fn start(root: &Path, emit: impl Fn(Vec<String>) + Send + 'static) -> Result<Self, String> {
        let base = root.to_path_buf();
        let mut deb = new_debouncer(DEBOUNCE, None, move |res: DebounceEventResult| {
            let Ok(events) = res else { return };
            let mut dirs = BTreeSet::new();
            for ev in events {
                for p in &ev.event.paths {
                    if hidden_below(&base, p) {
                        continue;
                    }
                    // The folder an entry lives in, and the entry itself when it is a folder.
                    if let Some(parent) = p.parent() {
                        dirs.insert(super::confine::simplify(parent).to_string_lossy().into_owned());
                    }
                    dirs.insert(super::confine::simplify(p).to_string_lossy().into_owned());
                }
            }
            if !dirs.is_empty() {
                emit(dirs.into_iter().collect());
            }
        })
        .map_err(|e| e.to_string())?;
        deb.watch(root, RecursiveMode::Recursive).map_err(|e| e.to_string())?;
        Ok(RootWatcher { _deb: deb })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn reports_the_folder_that_changed_and_ignores_dot_folders() {
        let d = tempfile::tempdir().unwrap();
        let root = super::super::confine::canonical_root(d.path()).unwrap();
        std::fs::create_dir(root.join(".git")).unwrap();
        let (tx, rx) = mpsc::channel();
        let tx = std::sync::Mutex::new(tx);
        let _w = RootWatcher::start(&root, move |dirs| {
            let _ = tx.lock().unwrap().send(dirs);
        })
        .unwrap();
        std::fs::write(root.join(".git").join("x"), "1").unwrap();
        assert!(rx.recv_timeout(Duration::from_millis(900)).is_err());
        std::fs::write(root.join("new.md"), "1").unwrap();
        let dirs = rx.recv_timeout(Duration::from_secs(5)).expect("a change");
        assert!(dirs.iter().any(|d| d.ends_with("new.md")));
    }
}

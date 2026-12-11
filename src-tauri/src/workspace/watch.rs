//! A recursive watcher on the opened root: changes arrive as the folders they happened in, debounced by 200 ms.
use ignore::gitignore::{Gitignore, GitignoreBuilder};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::BTreeSet;
use std::path::Path;
use std::sync::mpsc;
use std::time::Duration;

pub const CHANGED_EVENT: &str = "workspace://changed";
pub const DEBOUNCE: Duration = Duration::from_millis(200);

/// A plain recursive watcher (no file-id cache, which would walk and remember every file below the root, ignored
/// folders such as `node_modules` included) with its own 200 ms debounce on a small thread.
pub struct RootWatcher {
    _watcher: RecommendedWatcher,
}

/// True when a path has a dot-named part below `root` (those are never shown, so their changes are not news).
fn hidden_below(root: &Path, p: &Path) -> bool {
    p.strip_prefix(root).is_ok_and(|rel| rel.components().any(|c| c.as_os_str().to_string_lossy().starts_with('.')))
}

fn ignore_matcher(root: &Path) -> Gitignore {
    let mut b = GitignoreBuilder::new(root);
    let _ = b.add(root.join(".gitignore"));
    b.build().unwrap_or_else(|_| Gitignore::empty())
}

fn is_news(root: &Path, ig: &Gitignore, p: &Path) -> bool {
    if hidden_below(root, p) {
        return false;
    }
    match p.strip_prefix(root) {
        Ok(rel) if !rel.as_os_str().is_empty() => !ig.matched_path_or_any_parents(rel, p.is_dir()).is_ignore(),
        _ => true,
    }
}

impl RootWatcher {
    /// Starting walks nothing itself but does touch the file system: call it off the async runtime.
    pub fn start(root: &Path, emit: impl Fn(Vec<String>) + Send + 'static) -> Result<Self, String> {
        let base = root.to_path_buf();
        let ig = ignore_matcher(root);
        let (tx, rx) = mpsc::channel::<notify::Event>();
        let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            if let Ok(ev) = res {
                let _ = tx.send(ev);
            }
        })
        .map_err(|e| e.to_string())?;
        watcher.watch(root, RecursiveMode::Recursive).map_err(|e| e.to_string())?;
        std::thread::Builder::new()
            .name("workspace-watch".into())
            .spawn(move || {
                // The loop ends when the watcher is dropped (its sender goes with it).
                while let Ok(first) = rx.recv() {
                    let mut dirs = BTreeSet::new();
                    let mut take = |ev: notify::Event| {
                        for p in &ev.paths {
                            if !is_news(&base, &ig, p) {
                                continue;
                            }
                            // The folder an entry lives in, and the entry itself when it is a folder.
                            if let Some(parent) = p.parent() {
                                dirs.insert(super::confine::simplify(parent).to_string_lossy().into_owned());
                            }
                            dirs.insert(super::confine::simplify(p).to_string_lossy().into_owned());
                        }
                    };
                    take(first);
                    while let Ok(ev) = rx.recv_timeout(DEBOUNCE) {
                        take(ev);
                    }
                    if !dirs.is_empty() {
                        emit(dirs.into_iter().collect());
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(RootWatcher { _watcher: watcher })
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

    #[test]
    fn ignored_folders_are_not_news_and_a_big_one_does_not_slow_the_start() {
        let d = tempfile::tempdir().unwrap();
        let root = super::super::confine::canonical_root(d.path()).unwrap();
        std::fs::write(root.join(".gitignore"), "node_modules/\n").unwrap();
        let big = root.join("node_modules");
        for i in 0..40 {
            let sub = big.join(format!("pkg{i}"));
            std::fs::create_dir_all(&sub).unwrap();
            for j in 0..100 {
                std::fs::write(sub.join(format!("f{j}.js")), "x").unwrap();
            }
        }
        let (tx, rx) = mpsc::channel();
        let tx = std::sync::Mutex::new(tx);
        let t = std::time::Instant::now();
        let _w = RootWatcher::start(&root, move |dirs| {
            let _ = tx.lock().unwrap().send(dirs);
        })
        .unwrap();
        assert!(t.elapsed() < Duration::from_secs(2), "start took {:?}", t.elapsed());
        std::fs::write(big.join("pkg1").join("new.js"), "1").unwrap();
        assert!(rx.recv_timeout(Duration::from_millis(900)).is_err());
        std::fs::write(root.join("seen.md"), "1").unwrap();
        assert!(rx.recv_timeout(Duration::from_secs(5)).is_ok());
    }
}

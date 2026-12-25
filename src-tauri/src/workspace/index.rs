//! The folder tree (one folder at a time), the quick-open file index and the headings of a file.
use super::confine::{existing_inside, inside, simplify};
use super::{Workspace, WsError};
use ignore::WalkBuilder;
use serde::Serialize;
use std::path::Path;

/// Files the editor opens; the Explorer, quick open and folder search list these only.
pub const EXTENSIONS: [&str; 5] = ["md", "markdown", "mdown", "mkd", "txt"];
/// Quick open never indexes more files than this.
pub const INDEX_CAP: usize = 20_000;

pub fn is_document(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| EXTENSIONS.iter().any(|x| x.eq_ignore_ascii_case(e)))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub dir: bool,
    /// Last change, ms since the Unix epoch (0 when it is not known).
    pub modified: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Tree {
    /// The root as the user knows it (no `\\?\` prefix).
    pub root: String,
    pub name: String,
    pub entries: Vec<Entry>,
}

/// A walker that hides dot-entries and honours `.gitignore` (also outside a git repository), never following links.
pub fn walker(dir: &Path) -> WalkBuilder {
    let mut b = WalkBuilder::new(dir);
    b.hidden(true).git_ignore(true).git_global(false).git_exclude(false).require_git(false).follow_links(false);
    b
}

/// The visible children of `dir` (folders first, then documents, each by name). Anything that resolves outside `root`
/// (a junction or link pointing away) is left out.
pub fn list_dir(root: &Path, dir: &Path) -> Result<Vec<Entry>, WsError> {
    let dir = existing_inside(root, dir)?;
    let mut b = walker(&dir);
    b.max_depth(Some(1)).sort_by_file_name(|a, b| a.cmp(b));
    let mut dirs = Vec::new();
    let mut files = Vec::new();
    for item in b.build().flatten() {
        if item.depth() == 0 {
            continue;
        }
        let Some(ft) = item.file_type() else { continue };
        let path = item.path();
        let name = item.file_name().to_string_lossy().into_owned();
        let modified = item.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
        if ft.is_dir() {
            if path.canonicalize().is_ok_and(|c| inside(root, &c)) {
                dirs.push(Entry { name, path: simplify(path).to_string_lossy().into_owned(), dir: true, modified });
            }
        } else if ft.is_file() && is_document(path) {
            files.push(Entry { name, path: simplify(path).to_string_lossy().into_owned(), dir: false, modified });
        }
    }
    dirs.extend(files);
    Ok(dirs)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Index {
    pub files: Vec<String>,
    /// More files exist than `files` holds.
    pub truncated: bool,
}

/// Every document under `root`, up to `cap`.
pub fn build_index(root: &Path, cap: usize) -> Index {
    let mut files = Vec::new();
    let mut truncated = false;
    let r = root.to_path_buf();
    let walk = walker(root).filter_entry(move |e| !e.file_type().is_some_and(|t| t.is_dir()) || e.depth() == 0 || e.path().canonicalize().is_ok_and(|c| inside(&r, &c))).build();
    for item in walk.flatten() {
        if item.file_type().is_some_and(|t| t.is_file()) && is_document(item.path()) {
            if files.len() >= cap {
                truncated = true;
                break;
            }
            files.push(simplify(item.path()).to_string_lossy().into_owned());
        }
    }
    Index { files, truncated }
}

/// Headings of a Markdown source as the renderer sees them (lines are 1-based).
pub fn headings_of(text: &str) -> Vec<crate::render::markdown::Heading> {
    let opts = crate::render::markdown::RenderOpts { sourcepos: false, ..Default::default() };
    crate::render::markdown::render(text, &opts).headings
}

#[tauri::command]
pub async fn workspace_open(
    dir: std::path::PathBuf,
    app: crate::host::AppHandle,
    ws: tauri::State<'_, Workspace>,
    grants: tauri::State<'_, crate::grants::Grants>,
) -> Result<Tree, WsError> {
    // Only a folder from the Open folder dialog, a drop, the command line or the recent list, or one below it (R131).
    grants.check(&dir)?;
    let root = super::confine::canonical_root(&dir)?;
    let (r2, root_for_list) = (root.clone(), root.clone());
    let entries = tauri::async_runtime::spawn_blocking(move || list_dir(&root_for_list, &root_for_list)).await.map_err(|e| WsError::Io(e.to_string()))??;
    *ws.root.lock().map_err(|e| WsError::Io(e.to_string()))? = Some(root.clone());
    // A watcher that cannot start leaves the tree without live refresh, never without a tree. Starting (and
    // dropping the old one) touches the file system, so it runs off the async runtime.
    let old = ws.watcher.lock().map_err(|e| WsError::Io(e.to_string()))?.take();
    let w = tauri::async_runtime::spawn_blocking(move || {
        drop(old);
        super::watch::RootWatcher::start(&root, move |dirs| {
            use tauri::Emitter;
            let _ = app.emit(super::watch::CHANGED_EVENT, dirs);
        })
        .ok()
    })
    .await
    .map_err(|e| WsError::Io(e.to_string()))?;
    *ws.watcher.lock().map_err(|e| WsError::Io(e.to_string()))? = w;
    let shown = simplify(&r2);
    let name = shown.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| shown.to_string_lossy().into_owned());
    Ok(Tree { root: shown.to_string_lossy().into_owned(), name, entries })
}

#[tauri::command]
pub async fn workspace_close(ws: tauri::State<'_, Workspace>) -> Result<(), WsError> {
    *ws.root.lock().map_err(|e| WsError::Io(e.to_string()))? = None;
    *ws.watcher.lock().map_err(|e| WsError::Io(e.to_string()))? = None;
    Ok(())
}

#[tauri::command]
pub async fn workspace_list(dir: std::path::PathBuf, ws: tauri::State<'_, Workspace>, grants: tauri::State<'_, crate::grants::Grants>) -> Result<Vec<Entry>, WsError> {
    let root = ws.granted_root(&grants)?;
    let dir = super::from_page(&grants, dir)?;
    tauri::async_runtime::spawn_blocking(move || list_dir(&root, &dir)).await.map_err(|e| WsError::Io(e.to_string()))?
}

#[tauri::command]
pub async fn workspace_index(ws: tauri::State<'_, Workspace>, grants: tauri::State<'_, crate::grants::Grants>) -> Result<Index, WsError> {
    let root = ws.granted_root(&grants)?;
    tauri::async_runtime::spawn_blocking(move || build_index(&root, INDEX_CAP)).await.map_err(|e| WsError::Io(e.to_string()))
}

#[tauri::command]
pub async fn workspace_headings(
    path: std::path::PathBuf,
    ws: tauri::State<'_, Workspace>,
    grants: tauri::State<'_, crate::grants::Grants>,
) -> Result<Vec<crate::render::markdown::Heading>, WsError> {
    let root = ws.granted_root(&grants)?;
    let path = super::from_page(&grants, path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let p = existing_inside(&root, &path)?;
        let doc = crate::doc::io::open(&p).map_err(|e| WsError::Io(e.to_string()))?;
        Ok(headings_of(&doc.text))
    })
    .await
    .map_err(|e| WsError::Io(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::confine::canonical_root;

    fn tree() -> (tempfile::TempDir, std::path::PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let r = canonical_root(d.path()).unwrap();
        std::fs::create_dir_all(r.join("docs/deep")).unwrap();
        std::fs::create_dir(r.join(".git")).unwrap();
        std::fs::create_dir(r.join("build")).unwrap();
        std::fs::write(r.join("a.md"), "# A\n").unwrap();
        std::fs::write(r.join("b.txt"), "b").unwrap();
        std::fs::write(r.join("pic.png"), "x").unwrap();
        std::fs::write(r.join(".hidden.md"), "x").unwrap();
        std::fs::write(r.join("docs/deep/c.md"), "# C\n").unwrap();
        std::fs::write(r.join("build/out.md"), "x").unwrap();
        std::fs::write(r.join(".gitignore"), "build/\nskip.md\n").unwrap();
        std::fs::write(r.join("skip.md"), "x").unwrap();
        (d, r)
    }

    #[test]
    fn lists_one_folder_with_folders_first_and_hides_dot_and_ignored_entries() {
        let (_d, r) = tree();
        let names: Vec<_> = list_dir(&r, &r).unwrap().into_iter().map(|e| (e.name, e.dir)).collect();
        assert_eq!(names, vec![("docs".to_string(), true), ("a.md".to_string(), false), ("b.txt".to_string(), false)]);
    }

    #[test]
    fn children_come_on_request_and_only_inside_the_root() {
        let (_d, r) = tree();
        let sub = list_dir(&r, &r.join("docs")).unwrap();
        assert_eq!(sub.len(), 1);
        assert_eq!(sub[0].name, "deep");
        assert_eq!(list_dir(&r, r.parent().unwrap()), Err(WsError::Outside));
    }

    #[test]
    fn the_index_holds_every_document_but_not_ignored_ones() {
        let (_d, r) = tree();
        let idx = build_index(&r, INDEX_CAP);
        let mut names: Vec<_> = idx.files.iter().map(|f| Path::new(f).file_name().unwrap().to_string_lossy().into_owned()).collect();
        names.sort();
        assert_eq!(names, vec!["a.md", "b.txt", "c.md"]);
        assert!(!idx.truncated);
    }

    #[test]
    fn the_index_stops_at_the_cap_and_says_so() {
        let (_d, r) = tree();
        let idx = build_index(&r, 2);
        assert_eq!(idx.files.len(), 2);
        assert!(idx.truncated);
        assert!(!build_index(&r, 3).truncated);
    }

    #[test]
    fn headings_carry_level_text_slug_and_line() {
        let hs = headings_of("---\ntitle: x\n---\n# One\n\ntext\n\n## Two\n\n```\n# not\n```\n\nSetext\n======\n");
        let got: Vec<_> = hs.iter().map(|h| (h.level, h.text.as_str(), h.line)).collect();
        assert_eq!(got, vec![(1, "One", 4), (2, "Two", 8), (1, "Setext", 14)]);
        assert_eq!(hs[0].slug, "one");
    }
}

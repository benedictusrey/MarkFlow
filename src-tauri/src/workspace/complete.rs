//! What the editor's completion popover asks the disk for: the entries of a folder beside the document (for
//! `](`), and the front matter keys the other documents of that folder use. Both are read-only and small.
//!
//! A listing is confined: it may go up with `..` as far as the opened workspace root when the document is inside
//! it, otherwise no further than the document's own folder; a link or junction that leads out is never followed.
use super::confine::{canonical_root, inside};
use super::index::{is_document, walker};
use super::{Workspace, WsError};
use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};

/// A listing never holds more entries than this.
pub const LIST_CAP: usize = 200;
/// Only this many sibling documents are read for their front matter keys.
pub const KEY_FILES_CAP: usize = 50;
/// How much of a document is read to find its front matter.
const HEAD_BYTES: u64 = 8 * 1024;
/// A folder is not read past this many entries, whatever its size.
const SCAN_CAP: usize = 10_000;
const KEYS_CAP: usize = 100;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PathEntry {
    pub name: String,
    pub dir: bool,
}

/// The folder a listing may not leave: the root when the document is inside it, else the document's folder.
fn limit(folder: &Path, root: Option<&Path>) -> PathBuf {
    match root {
        Some(r) if inside(r, folder) => r.to_path_buf(),
        _ => folder.to_path_buf(),
    }
}

/// The entries of the folder that `partial` (the text typed after `](`) names, relative to the folder of `doc`.
/// Only the part of `partial` up to its last slash is used; the caller filters by what follows.
pub fn list_for(doc: &Path, root: Option<&Path>, partial: &str) -> Result<Vec<PathEntry>, WsError> {
    let folder = canonical_root(doc.parent().ok_or(WsError::NotFound)?)?;
    let bound = limit(&folder, root);
    let dir = match partial.rfind(['/', '\\']) {
        Some(i) => &partial[..=i],
        None => "",
    };
    // A path that starts at a drive or the root of a disk is not relative to anything.
    if dir.starts_with(['/', '\\']) || dir.contains(':') {
        return Err(WsError::Outside);
    }
    let rel: PathBuf = dir.split(['/', '\\']).filter(|p| !p.is_empty() && *p != ".").collect();
    let target = folder.join(rel).canonicalize()?;
    if !inside(&bound, &target) || !target.is_dir() {
        return Err(if target.is_dir() { WsError::Outside } else { WsError::NotFound });
    }
    let mut b = walker(&target);
    b.max_depth(Some(1)).sort_by_file_name(|a, b| a.cmp(b));
    let mut dirs = Vec::new();
    let mut files = Vec::new();
    for item in b.build().flatten() {
        if item.depth() == 0 {
            continue;
        }
        if dirs.len() + files.len() >= SCAN_CAP {
            break;
        }
        let Some(ft) = item.file_type() else { continue };
        let path = item.path();
        let mut is_dir = ft.is_dir();
        if ft.is_dir() || ft.is_symlink() {
            // Where it really leads: out of the limit means it is not offered.
            let Ok(c) = path.canonicalize() else { continue };
            if !inside(&bound, &c) {
                continue;
            }
            is_dir = c.is_dir();
        }
        let name = item.file_name().to_string_lossy().into_owned();
        if is_dir {
            dirs.push(PathEntry { name, dir: true });
        } else {
            files.push(PathEntry { name, dir: false });
        }
    }
    dirs.extend(files);
    dirs.truncate(LIST_CAP);
    Ok(dirs)
}

/// The top-level keys of a YAML front matter block at the start of `head`.
pub fn front_matter_keys(head: &str) -> Vec<String> {
    let head = head.strip_prefix('\u{feff}').unwrap_or(head);
    let (Some(fm), _) = crate::render::markdown::split_front_matter(head) else { return Vec::new() };
    if fm.kind != "yaml" {
        return Vec::new();
    }
    let mut keys = Vec::new();
    for line in fm.raw.lines() {
        let Some((key, _)) = line.split_once(':') else { continue };
        let ok = key.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_') && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
        if ok {
            keys.push(key.to_owned());
        }
    }
    keys
}

/// The front matter keys used by the other documents in the folder of `doc` (at most `KEY_FILES_CAP` of them).
pub fn keys_beside(doc: &Path) -> Result<Vec<String>, WsError> {
    let folder = canonical_root(doc.parent().ok_or(WsError::NotFound)?)?;
    let me = doc.file_name().map(|n| n.to_os_string());
    let mut names: Vec<PathBuf> = std::fs::read_dir(&folder)?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()) && !e.file_name().to_string_lossy().starts_with('.'))
        .map(|e| e.path())
        .filter(|p| is_document(p) && p.file_name().map(|n| n.to_os_string()) != me)
        .collect();
    names.sort();
    names.truncate(KEY_FILES_CAP);
    let mut keys = std::collections::BTreeSet::new();
    for p in names {
        let mut buf = Vec::new();
        if std::fs::File::open(&p).and_then(|f| f.take(HEAD_BYTES).read_to_end(&mut buf)).is_err() {
            continue;
        }
        keys.extend(front_matter_keys(&String::from_utf8_lossy(&buf)));
    }
    Ok(keys.into_iter().take(KEYS_CAP).collect())
}

#[tauri::command]
pub async fn complete_paths(doc_path: PathBuf, partial: String, ws: tauri::State<'_, Workspace>, grants: tauri::State<'_, crate::grants::Grants>) -> Result<Vec<PathEntry>, WsError> {
    grants.check_read(&doc_path)?;
    let root = ws.granted_root(&grants).ok();
    tauri::async_runtime::spawn_blocking(move || list_for(&doc_path, root.as_deref(), &partial)).await.map_err(|e| WsError::Io(e.to_string()))?
}

#[tauri::command]
pub async fn complete_front_matter_keys(doc_path: PathBuf, grants: tauri::State<'_, crate::grants::Grants>) -> Result<Vec<String>, WsError> {
    grants.check_read(&doc_path)?;
    tauri::async_runtime::spawn_blocking(move || keys_beside(&doc_path)).await.map_err(|e| WsError::Io(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    /// root/ { a.md, notes/{ n.md, deep/{ d.md } }, assets/{ p.png }, build/, .git/, .hid.md, skip.md, .gitignore }
    fn tree() -> (tempfile::TempDir, PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let r = canonical_root(d.path()).unwrap();
        for dir in ["notes/deep", "assets", "build", ".git"] {
            std::fs::create_dir_all(r.join(dir)).unwrap();
        }
        for f in ["a.md", "notes/n.md", "notes/deep/d.md", "assets/p.png", ".hid.md", "skip.md", "build/o.md"] {
            std::fs::write(r.join(f), "x").unwrap();
        }
        std::fs::write(r.join(".gitignore"), "build/\nskip.md\n").unwrap();
        (d, r)
    }

    fn names(v: Vec<PathEntry>) -> Vec<String> {
        v.into_iter().map(|e| if e.dir { format!("{}/", e.name) } else { e.name }).collect()
    }

    #[test]
    fn lists_the_folder_beside_the_document_folders_first_without_hidden_or_ignored_entries() {
        let (_d, r) = tree();
        let got = names(list_for(&r.join("a.md"), Some(&r), "").unwrap());
        assert_eq!(got, ["assets/", "notes/", "a.md"]);
        // `./` and a half-typed name name the same folder; the caller filters.
        assert_eq!(names(list_for(&r.join("a.md"), Some(&r), "./").unwrap()), got);
        assert_eq!(names(list_for(&r.join("a.md"), Some(&r), "./no").unwrap()), got);
        assert_eq!(names(list_for(&r.join("a.md"), None, "notes/").unwrap()), ["deep/", "n.md"]);
        assert_eq!(names(list_for(&r.join("a.md"), None, "notes\\deep\\").unwrap()), ["d.md"]);
    }

    #[test]
    fn dot_dot_goes_up_to_the_workspace_root_and_never_above() {
        let (_d, r) = tree();
        let doc = r.join("notes/deep/d.md");
        assert_eq!(names(list_for(&doc, Some(&r), "../").unwrap()), ["deep/", "n.md"]);
        assert_eq!(names(list_for(&doc, Some(&r), "../../").unwrap()), ["assets/", "notes/", "a.md"]);
        assert_eq!(list_for(&doc, Some(&r), "../../../"), Err(WsError::Outside));
        assert_eq!(list_for(&doc, Some(&r), "../../../../"), Err(WsError::Outside));
        // An absolute path is not relative to the document.
        assert_eq!(list_for(&doc, Some(&r), "/"), Err(WsError::Outside));
        assert_eq!(list_for(&doc, Some(&r), "C:/"), Err(WsError::Outside));
    }

    #[test]
    fn without_a_workspace_the_document_folder_is_the_limit() {
        let (_d, r) = tree();
        let doc = r.join("notes/n.md");
        assert_eq!(names(list_for(&doc, None, "./").unwrap()), ["deep/", "n.md"]);
        assert_eq!(list_for(&doc, None, "../"), Err(WsError::Outside));
        // A document outside the opened folder is limited to its own folder, not to that root.
        let other = tempfile::tempdir().unwrap();
        let o = canonical_root(other.path()).unwrap();
        std::fs::create_dir(o.join("sub")).unwrap();
        std::fs::write(o.join("sub/x.md"), "x").unwrap();
        assert_eq!(list_for(&o.join("sub/x.md"), Some(&r), "../"), Err(WsError::Outside));
        assert_eq!(names(list_for(&o.join("sub/x.md"), Some(&r), "").unwrap()), ["x.md"]);
    }

    #[test]
    fn a_missing_folder_is_not_found() {
        let (_d, r) = tree();
        assert_eq!(list_for(&r.join("a.md"), Some(&r), "nope/"), Err(WsError::NotFound));
    }

    #[cfg(windows)]
    fn link(from: &Path, to: &Path) -> bool {
        std::process::Command::new("cmd").args(["/C", "mklink", "/J", &from.to_string_lossy(), &to.to_string_lossy()]).output().map(|o| o.status.success()).unwrap_or(false)
    }
    #[cfg(not(windows))]
    fn link(from: &Path, to: &Path) -> bool {
        std::os::unix::fs::symlink(to, from).is_ok()
    }

    #[test]
    fn a_link_that_leads_out_of_the_limit_is_neither_listed_nor_followed() {
        let (_d, r) = tree();
        let other = tempfile::tempdir().unwrap();
        std::fs::write(other.path().join("secret.md"), "x").unwrap();
        let l = r.join("out");
        if !link(&l, other.path()) {
            eprintln!("could not create a link here; skipped");
            return;
        }
        let got = names(list_for(&r.join("a.md"), Some(&r), "").unwrap());
        assert!(!got.iter().any(|n| n.starts_with("out")), "{got:?}");
        assert_eq!(list_for(&r.join("a.md"), Some(&r), "out/"), Err(WsError::Outside));
        #[cfg(windows)]
        let _ = std::fs::remove_dir(&l);
    }

    #[test]
    fn a_listing_is_capped() {
        let d = tempfile::tempdir().unwrap();
        let r = canonical_root(d.path()).unwrap();
        for i in 0..(LIST_CAP + 40) {
            std::fs::write(r.join(format!("f{i:04}.md")), "x").unwrap();
        }
        assert_eq!(list_for(&r.join("f0000.md"), None, "").unwrap().len(), LIST_CAP);
    }

    #[test]
    fn keys_come_from_the_front_matter_of_the_other_documents_in_the_folder() {
        let d = tempfile::tempdir().unwrap();
        let r = canonical_root(d.path()).unwrap();
        std::fs::write(r.join("me.md"), "---\nmine: 1\n---\n").unwrap();
        std::fs::write(r.join("a.md"), "---\ntitle: A\nlayout: post\ntags:\n  - x\n  - y\nnested:\n  inner: 1\n---\n# A\n").unwrap();
        std::fs::write(r.join("b.md"), "\u{feff}---\nweight: 3\ntitle: B\n---\n").unwrap();
        std::fs::write(r.join("c.md"), "# no front matter\nfoo: bar\n").unwrap();
        std::fs::write(r.join("t.md"), "+++\ntoml = 1\n+++\n").unwrap();
        std::fs::write(r.join("d.txt.png"), "---\nnot: doc\n---\n").unwrap();
        assert_eq!(keys_beside(&r.join("me.md")).unwrap(), ["layout", "nested", "tags", "title", "weight"]);
    }

    #[test]
    fn only_so_many_documents_are_read_for_keys() {
        let d = tempfile::tempdir().unwrap();
        let r = canonical_root(d.path()).unwrap();
        for i in 0..(KEY_FILES_CAP + 5) {
            std::fs::write(r.join(format!("n{i:03}.md")), format!("---\nk{i:03}: 1\n---\n")).unwrap();
        }
        std::fs::write(r.join("me.md"), "x").unwrap();
        let keys = keys_beside(&r.join("me.md")).unwrap();
        assert_eq!(keys.len(), KEY_FILES_CAP);
        assert!(keys.contains(&"k000".to_string()) && !keys.contains(&format!("k{:03}", KEY_FILES_CAP)));
    }
}

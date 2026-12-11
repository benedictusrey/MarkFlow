//! The Explorer's file operations: new file, new folder, rename, move to the Recycle Bin.
use super::confine::{child_inside, existing_inside, simplify, validate_name};
use super::{Workspace, WsError};
use serde::Deserialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum NewKind {
    File,
    Folder,
}

fn shown(p: &Path) -> String {
    simplify(p).to_string_lossy().into_owned()
}

/// Create an empty file or a folder called `name` inside `parent`. Never overwrites.
pub fn create(root: &Path, parent: &Path, name: &str, kind: NewKind) -> Result<String, WsError> {
    let target = child_inside(root, parent, name)?;
    match kind {
        NewKind::File => {
            std::fs::OpenOptions::new().write(true).create_new(true).open(&target)?;
        }
        NewKind::Folder => std::fs::create_dir(&target)?,
    }
    Ok(shown(&target))
}

/// Rename `path` to `new_name` in the same folder. A change of letter case alone is allowed.
pub fn rename(root: &Path, path: &Path, new_name: &str) -> Result<(PathBuf, PathBuf), WsError> {
    validate_name(new_name)?;
    let from = existing_inside(root, path)?;
    if from == *root {
        return Err(WsError::Outside);
    }
    let parent = from.parent().ok_or(WsError::Outside)?;
    let to = parent.join(new_name);
    if to.exists() {
        // The same entry under another case of its own name is a rename, not a clash.
        let same = to.canonicalize().is_ok_and(|c| c == from);
        if !same {
            return Err(WsError::Exists);
        }
    }
    std::fs::rename(&from, &to)?;
    Ok((from, to))
}

/// Move `path` to the Recycle Bin through `trash` (a closure, so tests can see the call). The root itself cannot go.
pub fn delete_with(root: &Path, path: &Path, trash: &dyn Fn(&Path) -> Result<(), String>) -> Result<PathBuf, WsError> {
    let target = existing_inside(root, path)?;
    if target == *root {
        return Err(WsError::Outside);
    }
    trash(&target).map_err(WsError::Io)?;
    Ok(target)
}

#[tauri::command]
pub async fn workspace_create(parent: PathBuf, name: String, kind: NewKind, ws: tauri::State<'_, Workspace>) -> Result<String, WsError> {
    let root = ws.root()?;
    tauri::async_runtime::spawn_blocking(move || create(&root, &parent, &name, kind)).await.map_err(|e| WsError::Io(e.to_string()))?
}

/// Rename; the local history of a renamed file moves with it. Resolves to the new path.
#[tauri::command]
pub async fn workspace_rename(
    path: PathBuf,
    new_name: String,
    ws: tauri::State<'_, Workspace>,
    history: tauri::State<'_, crate::doc::history::History>,
) -> Result<String, WsError> {
    let root = ws.root()?;
    let (from, to) = tauri::async_runtime::spawn_blocking(move || rename(&root, &path, &new_name)).await.map_err(|e| WsError::Io(e.to_string()))??;
    if to.is_file() {
        history.rename(&simplify(&from), &simplify(&to));
    }
    Ok(shown(&to))
}

#[tauri::command]
pub async fn workspace_delete(path: PathBuf, ws: tauri::State<'_, Workspace>) -> Result<(), WsError> {
    let root = ws.root()?;
    tauri::async_runtime::spawn_blocking(move || delete_with(&root, &path, &|p| trash::delete(p).map_err(|e| e.to_string()).map(|_| ())).map(|_| ()))
        .await
        .map_err(|e| WsError::Io(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::confine::canonical_root;
    use std::cell::RefCell;

    fn root() -> (tempfile::TempDir, PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let r = canonical_root(d.path()).unwrap();
        std::fs::create_dir(r.join("sub")).unwrap();
        std::fs::write(r.join("a.md"), "x").unwrap();
        (d, r)
    }

    #[test]
    fn creates_a_file_and_a_folder_and_never_overwrites() {
        let (_d, r) = root();
        let f = create(&r, &r.join("sub"), "n.md", NewKind::File).unwrap();
        assert!(Path::new(&f).is_file());
        let d = create(&r, &r, "inner", NewKind::Folder).unwrap();
        assert!(Path::new(&d).is_dir());
        assert_eq!(create(&r, &r, "a.md", NewKind::File), Err(WsError::Exists));
        assert_eq!(std::fs::read_to_string(r.join("a.md")).unwrap(), "x");
    }

    #[test]
    fn creation_refuses_bad_names_and_parents_outside() {
        let (_d, r) = root();
        for bad in ["../x.md", "a/b.md", "CON", "NUL.md", "dot.", ""] {
            assert!(create(&r, &r, bad, NewKind::File).is_err(), "{bad:?}");
        }
        assert_eq!(create(&r, r.parent().unwrap(), "x.md", NewKind::File), Err(WsError::Outside));
    }

    #[test]
    fn renames_in_place_refuses_clashes_escapes_and_the_root() {
        let (_d, r) = root();
        let (from, to) = rename(&r, &r.join("a.md"), "b.md").unwrap();
        assert_eq!(from, r.join("a.md"));
        assert!(to.is_file() && !from.exists());
        std::fs::write(r.join("c.md"), "y").unwrap();
        assert_eq!(rename(&r, &r.join("c.md"), "b.md"), Err(WsError::Exists));
        assert!(rename(&r, &r.join("c.md"), "../c.md").is_err());
        assert!(rename(&r, &r.join("c.md"), "PRN.md").is_err());
        assert_eq!(rename(&r, &r, "other"), Err(WsError::Outside));
        assert_eq!(rename(&r, &r.parent().unwrap().join("zzz"), "q"), Err(WsError::NotFound));
        // Case alone is a rename.
        assert!(rename(&r, &r.join("c.md"), "C.md").is_ok());
    }

    #[test]
    fn delete_hands_the_canonical_path_to_the_recycle_bin_and_nothing_else() {
        let (_d, r) = root();
        let seen = RefCell::new(Vec::new());
        let ok = |p: &Path| -> Result<(), String> {
            seen.borrow_mut().push(p.to_path_buf());
            Ok(())
        };
        delete_with(&r, &r.join("sub").join("..").join("a.md"), &ok).unwrap();
        assert_eq!(*seen.borrow(), vec![r.join("a.md")]);
        assert_eq!(delete_with(&r, &r, &ok), Err(WsError::Outside));
        assert_eq!(delete_with(&r, r.parent().unwrap(), &ok), Err(WsError::Outside));
        assert_eq!(seen.borrow().len(), 1, "the bin is never asked about anything outside");
        let fail = |_: &Path| -> Result<(), String> { Err("no bin".into()) };
        assert_eq!(delete_with(&r, &r.join("a.md"), &fail), Err(WsError::Io("no bin".into())));
    }
}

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
    move_without_replacing(&from, &to)?;
    Ok((from, to))
}

/// Move `from` to `to`, never replacing something that is there (`std::fs::rename` replaces a file on Windows,
/// and a check beforehand can lose a race): `MoveFileExW` without `MOVEFILE_REPLACE_EXISTING` refuses instead.
#[cfg(windows)]
fn move_without_replacing(from: &Path, to: &Path) -> Result<(), WsError> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::MoveFileExW;
    let wide = |p: &Path| p.as_os_str().encode_wide().chain(std::iter::once(0)).collect::<Vec<u16>>();
    // SAFETY: both buffers are NUL-terminated and live for the call.
    let ok = unsafe { MoveFileExW(wide(from).as_ptr(), wide(to).as_ptr(), 0) };
    if ok == 0 {
        return Err(std::io::Error::last_os_error().into());
    }
    Ok(())
}

/// `renameat2` with `RENAME_NOREPLACE`. A file system that does not know the flag (some network ones) gets a plain
/// rename, after the check the callers have made.
#[cfg(target_os = "linux")]
fn move_without_replacing(from: &Path, to: &Path) -> Result<(), WsError> {
    use rustix::{fs, io::Errno};
    match fs::renameat_with(fs::CWD, from, fs::CWD, to, fs::RenameFlags::NOREPLACE) {
        Err(Errno::INVAL | Errno::NOSYS | Errno::OPNOTSUPP) => std::fs::rename(from, to).map_err(Into::into),
        done => done.map_err(|e| std::io::Error::from(e).into()),
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
fn move_without_replacing(from: &Path, to: &Path) -> Result<(), WsError> {
    std::fs::rename(from, to).map_err(Into::into)
}

/// Move `path` into the existing `folder`, keeping its name. A folder cannot go into itself, and nothing is replaced.
pub fn move_to(root: &Path, path: &Path, folder: &Path) -> Result<(PathBuf, PathBuf), WsError> {
    let from = existing_inside(root, path)?;
    let dir = existing_inside(root, folder)?;
    if from == *root || !dir.is_dir() || super::confine::inside(&from, &dir) {
        return Err(WsError::Outside);
    }
    let to = dir.join(from.file_name().ok_or(WsError::Outside)?);
    if to == from {
        return Ok((from, to));
    }
    if to.exists() {
        return Err(WsError::Exists);
    }
    move_without_replacing(&from, &to)?;
    Ok((from, to))
}

/// Copy a file beside itself as `name copy.md`, `name copy 2.md`, … Never overwrites.
pub fn duplicate(root: &Path, path: &Path) -> Result<PathBuf, WsError> {
    let from = existing_inside(root, path)?;
    if !from.is_file() {
        return Err(WsError::NotFound);
    }
    let stem = from.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let ext = from.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let text = std::fs::read(&from)?;
    for n in 1..1000 {
        let to = from.with_file_name(if n == 1 { format!("{stem} copy{ext}") } else { format!("{stem} copy {n}{ext}") });
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&to) {
            Ok(mut f) => {
                std::io::Write::write_all(&mut f, &text)?;
                return Ok(to);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e.into()),
        }
    }
    Err(WsError::Exists)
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
pub async fn workspace_create(parent: PathBuf, name: String, kind: NewKind, ws: tauri::State<'_, Workspace>, grants: tauri::State<'_, crate::grants::Grants>) -> Result<String, WsError> {
    // What is made lies inside the root, so it is granted through the root's grant.
    let root = ws.granted_root(&grants)?;
    let parent = super::from_page(&grants, parent)?;
    tauri::async_runtime::spawn_blocking(move || create(&root, &parent, &name, kind)).await.map_err(|e| WsError::Io(e.to_string()))?
}

/// Rename; the local history and the ignores sidecar of a renamed file move with it. Resolves to the new path.
#[tauri::command]
pub async fn workspace_rename(
    path: PathBuf,
    new_name: String,
    ws: tauri::State<'_, Workspace>,
    history: tauri::State<'_, crate::doc::history::History>,
    ignores: tauri::State<'_, crate::suggest::ignores::IgnoreStore>,
    grants: tauri::State<'_, crate::grants::Grants>,
) -> Result<String, WsError> {
    let root = ws.granted_root(&grants)?;
    let path = super::from_page(&grants, path)?;
    let (from, to) = tauri::async_runtime::spawn_blocking(move || rename(&root, &path, &new_name)).await.map_err(|e| WsError::Io(e.to_string()))??;
    // A rename keeps the grant (R131).
    grants.rename(&from, &to);
    history_follows(&history, &from, &to);
    sidecars_follow(&ignores, &from, &to);
    Ok(shown(&to))
}

/// Move into another folder; history, ignores and the grant follow as for a rename. Resolves to the new path.
#[tauri::command]
pub async fn workspace_move(
    path: PathBuf,
    folder: PathBuf,
    ws: tauri::State<'_, Workspace>,
    history: tauri::State<'_, crate::doc::history::History>,
    ignores: tauri::State<'_, crate::suggest::ignores::IgnoreStore>,
    grants: tauri::State<'_, crate::grants::Grants>,
) -> Result<String, WsError> {
    let root = ws.granted_root(&grants)?;
    let path = super::from_page(&grants, path)?;
    let folder = super::from_page(&grants, folder)?;
    let (from, to) = tauri::async_runtime::spawn_blocking(move || move_to(&root, &path, &folder)).await.map_err(|e| WsError::Io(e.to_string()))??;
    if from != to {
        grants.rename(&from, &to);
        history_follows(&history, &from, &to);
        sidecars_follow(&ignores, &from, &to);
    }
    Ok(shown(&to))
}

#[tauri::command]
pub async fn workspace_duplicate(path: PathBuf, ws: tauri::State<'_, Workspace>, grants: tauri::State<'_, crate::grants::Grants>) -> Result<String, WsError> {
    let root = ws.granted_root(&grants)?;
    let path = super::from_page(&grants, path)?;
    tauri::async_runtime::spawn_blocking(move || duplicate(&root, &path).map(|p| shown(&p))).await.map_err(|e| WsError::Io(e.to_string()))?
}

/// The local history of a renamed file, or of every file in a renamed folder, moves with it.
pub fn history_follows(history: &crate::doc::history::History, from: &Path, to: &Path) {
    if to.is_file() {
        history.rename(&simplify(from), &simplify(to));
    } else if to.is_dir() {
        for (old, new) in files_moved(from, to) {
            history.rename(&simplify(&old), &simplify(&new));
        }
    }
}

/// The ignores sidecar (and its "never send to AI" flag) of a renamed file, or of every file in a renamed folder, moves
/// with it. A sidecar that cannot be moved stays where it is and is logged: a flag is never lost.
pub fn sidecars_follow(store: &crate::suggest::ignores::IgnoreStore, from: &Path, to: &Path) {
    let pairs = if to.is_file() {
        vec![(from.to_path_buf(), to.to_path_buf())]
    } else if to.is_dir() {
        files_moved(from, to)
    } else {
        Vec::new()
    };
    for (old, new) in pairs {
        if let Err(e) = store.move_sidecar(&simplify(&old), &simplify(&new)) {
            eprintln!("markflow: could not move the ignores of {} to {}: {e}", old.display(), new.display());
        }
    }
}

/// Every file now under `to` paired with where it was under `from` (bounded, so a huge tree cannot stall a rename).
pub fn files_moved(from: &Path, to: &Path) -> Vec<(PathBuf, PathBuf)> {
    let mut out = Vec::new();
    let mut stack = vec![to.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            let Ok(t) = e.file_type() else { continue };
            if t.is_symlink() {
                continue;
            }
            let p = e.path();
            if t.is_dir() {
                stack.push(p);
            } else if out.len() < 50_000 {
                if let Ok(rel) = p.strip_prefix(to) {
                    out.push((from.join(rel), p.clone()));
                }
            }
        }
    }
    out
}

#[tauri::command]
pub async fn workspace_delete(path: PathBuf, ws: tauri::State<'_, Workspace>, grants: tauri::State<'_, crate::grants::Grants>) -> Result<(), WsError> {
    let root = ws.granted_root(&grants)?;
    let path = super::from_page(&grants, path)?;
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
        // An existing target is never replaced, not even by a race past the check.
        std::fs::write(r.join("keep.md"), "keep").unwrap();
        std::fs::write(r.join("mover.md"), "mover").unwrap();
        #[cfg(any(windows, target_os = "linux"))]
        assert!(move_without_replacing(&r.join("mover.md"), &r.join("keep.md")).is_err());
        assert_eq!(std::fs::read_to_string(r.join("keep.md")).unwrap(), "keep");
        assert!(r.join("mover.md").exists());
        // Case alone is a rename.
        assert!(rename(&r, &r.join("c.md"), "C.md").is_ok());
    }

    #[test]
    fn moves_inside_the_root_only_and_never_replaces() {
        let (_d, r) = root();
        let (from, to) = move_to(&r, &r.join("a.md"), &r.join("sub")).unwrap();
        assert!(to == r.join("sub").join("a.md") && to.is_file() && !from.exists());
        // Dropped where it already is: nothing happens.
        assert_eq!(move_to(&r, &to, &r.join("sub")).unwrap(), (to.clone(), to.clone()));
        std::fs::write(r.join("a.md"), "other").unwrap();
        assert_eq!(move_to(&r, &r.join("a.md"), &r.join("sub")), Err(WsError::Exists));
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "x");
        std::fs::create_dir(r.join("sub").join("deep")).unwrap();
        assert_eq!(move_to(&r, &r.join("sub"), &r.join("sub").join("deep")), Err(WsError::Outside));
        assert_eq!(move_to(&r, &r.join("sub"), &r.join("sub")), Err(WsError::Outside));
        assert_eq!(move_to(&r, &r, &r.join("sub")), Err(WsError::Outside));
        assert_eq!(move_to(&r, &r.join("a.md"), r.parent().unwrap()), Err(WsError::Outside));
        assert!(move_to(&r, &r.join("a.md"), &to).is_err(), "a file is not a folder");
    }

    #[test]
    fn a_duplicate_gets_the_next_free_name() {
        let (_d, r) = root();
        assert_eq!(duplicate(&r, &r.join("a.md")).unwrap(), r.join("a copy.md"));
        assert_eq!(duplicate(&r, &r.join("a.md")).unwrap(), r.join("a copy 2.md"));
        assert_eq!(std::fs::read_to_string(r.join("a copy 2.md")).unwrap(), "x");
        assert!(duplicate(&r, &r.join("sub")).is_err());
        assert!(duplicate(&r, r.parent().unwrap()).is_err());
    }

    #[test]
    fn a_renamed_folder_pairs_each_file_with_its_old_path() {
        let (_d, r) = root();
        std::fs::create_dir_all(r.join("new").join("deep")).unwrap();
        std::fs::write(r.join("new").join("deep").join("n.md"), "x").unwrap();
        let mut got = files_moved(&r.join("old"), &r.join("new"));
        got.sort();
        assert_eq!(got, vec![(r.join("old").join("deep").join("n.md"), r.join("new").join("deep").join("n.md"))]);
    }

    #[test]
    fn renaming_a_folder_moves_the_history_of_the_files_in_it() {
        use crate::doc::encoding::{Enc, Eol};
        let (_d, r) = root();
        let h = crate::doc::history::History::new(r.parent().unwrap().join("hist-test"));
        std::fs::create_dir_all(r.join("old")).unwrap();
        std::fs::write(r.join("old").join("n.md"), "x").unwrap();
        h.record_at(&simplify(&r.join("old").join("n.md")), "v1", &Enc::Utf8, false, Eol::Lf, std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as u64).unwrap();
        let (from, to) = rename(&r, &r.join("old"), "new").unwrap();
        history_follows(&h, &from, &to);
        assert_eq!(h.list(&simplify(&r.join("new").join("n.md"))).len(), 1);
        assert!(h.list(&simplify(&r.join("old").join("n.md"))).is_empty());
        let _ = std::fs::remove_dir_all(r.parent().unwrap().join("hist-test"));
    }

    fn flagged(rules: &[&str]) -> crate::suggest::ignores::DocIgnores {
        crate::suggest::ignores::DocIgnores { rules: rules.iter().map(|s| s.to_string()).collect(), never_send: true }
    }

    #[test]
    fn renaming_a_file_moves_its_ignores_and_never_send_flag() {
        let (_d, r) = root();
        let s = crate::suggest::ignores::IgnoreStore::new(r.parent().unwrap().join("ig-file"));
        s.set(&r.join("a.md"), &flagged(&["style.filler"])).unwrap();
        let (from, to) = rename(&r, &r.join("a.md"), "b.md").unwrap();
        sidecars_follow(&s, &from, &to);
        assert_eq!(s.try_get(&to).unwrap(), flagged(&["style.filler"]));
        assert!(!s.file_for(&from).exists(), "the old sidecar is gone once the new one is written");
        let _ = std::fs::remove_dir_all(r.parent().unwrap().join("ig-file"));
    }

    #[test]
    fn renaming_a_folder_moves_the_ignores_of_every_file_in_it() {
        let (_d, r) = root();
        let s = crate::suggest::ignores::IgnoreStore::new(r.parent().unwrap().join("ig-dir"));
        std::fs::create_dir_all(r.join("old").join("deep")).unwrap();
        std::fs::write(r.join("old").join("deep").join("n.md"), "x").unwrap();
        std::fs::write(r.join("old").join("plain.md"), "x").unwrap();
        s.set(&r.join("old").join("deep").join("n.md"), &flagged(&[])).unwrap();
        let (from, to) = rename(&r, &r.join("old"), "new").unwrap();
        sidecars_follow(&s, &from, &to);
        assert!(s.try_get(&r.join("new").join("deep").join("n.md")).unwrap().never_send);
        assert!(!s.file_for(&r.join("old").join("deep").join("n.md")).exists());
        // A file without a sidecar gets none.
        assert!(!s.file_for(&r.join("new").join("plain.md")).exists());
        let _ = std::fs::remove_dir_all(r.parent().unwrap().join("ig-dir"));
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

//! Path grants (R131): the webview may only name files and folders that reached it from a Rust-side origin.
//!
//! Origins: the native open/save dialogs, files dropped on the window, launch arguments (first and second
//! instance), the recent list, hot-exit recovery entries, the template list, the settings file, folders opened
//! with Open folder (everything below them) and files a workspace operation made or renamed under such a folder.
//! Every IPC command that takes a path from JS checks it here and answers `PathNotGranted` otherwise.
//!
//! Paths are compared canonically (links and junctions resolved, `\\?\` dropped) and, on Windows, without regard to
//! case. A file that does not exist yet (Save as) is resolved through its existing parent folder.
use crate::workspace::confine::{inside, simplify};
use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

/// The path did not come from a Rust-side origin. Serializes as `{ kind: "PathNotGranted", message }`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("MarkFlow has not been given access to that file or folder.")]
pub struct PathNotGranted;

impl serde::Serialize for PathNotGranted {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut st = s.serialize_struct("PathNotGranted", 2)?;
        st.serialize_field("kind", "PathNotGranted")?;
        st.serialize_field("message", &self.to_string())?;
        st.end()
    }
}

#[derive(Default)]
struct Inner {
    /// Keys of single files.
    files: HashSet<String>,
    /// Canonical folders: everything below them is granted.
    roots: Vec<PathBuf>,
    /// Canonical folders of open documents: Markdown and text files below them may be read (preview links).
    doc_dirs: Vec<PathBuf>,
}

/// Managed state: what the webview may name.
#[derive(Default)]
pub struct Grants(Mutex<Inner>);

/// The canonical form of an absolute `path`: an existing one with every link resolved, a missing one as its
/// existing parent's canonical form plus its name. `None` for a relative path, a name of `.` or `..`, or a
/// missing path whose parent does not exist either.
pub fn resolve(path: &Path) -> Option<PathBuf> {
    if !path.is_absolute() {
        return None;
    }
    if let Ok(c) = std::fs::canonicalize(path) {
        return Some(simplify(&c));
    }
    if path.components().any(|c| matches!(c, Component::ParentDir | Component::CurDir)) {
        return None;
    }
    let name = path.file_name()?;
    let parent = std::fs::canonicalize(path.parent()?).ok()?;
    if !parent.is_dir() {
        return None;
    }
    Some(simplify(&parent).join(name))
}

fn key(p: &Path) -> String {
    let s = p.to_string_lossy();
    if cfg!(windows) {
        s.to_lowercase()
    } else {
        s.into_owned()
    }
}

fn same(a: &Path, b: &Path) -> bool {
    key(a) == key(b)
}

/// Extensions a preview link may open as a tab through the document-folder rule.
fn is_document(p: &Path) -> bool {
    crate::workspace::index::is_document(p)
}

/// The folder of `doc` that may serve as a read root, unless it is a drive root or the user's profile itself.
fn doc_dir_of(doc: &Path) -> Option<PathBuf> {
    let profile = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    crate::commands::asset_dir_for(doc, profile.as_deref()).map(|d| simplify(&d))
}

impl Grants {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Grant one file (it need not exist yet: a Save as target).
    pub fn grant_file(&self, path: &Path) {
        if let Some(c) = resolve(path) {
            self.lock().files.insert(key(&c));
        }
    }

    /// Grant an existing folder and everything below it.
    pub fn grant_root(&self, dir: &Path) {
        let Some(c) = resolve(dir).filter(|c| c.is_dir()) else { return };
        let mut g = self.lock();
        if !g.roots.iter().any(|r| same(r, &c)) {
            g.roots.push(c);
        }
    }

    /// Grant what `path` is: a folder as a root, anything else as a file.
    pub fn grant(&self, path: &Path) {
        if path.is_dir() {
            self.grant_root(path);
        } else {
            self.grant_file(path);
        }
    }

    pub fn grant_all<P: AsRef<Path>>(&self, paths: &[P]) {
        for p in paths {
            self.grant(p.as_ref());
        }
    }

    /// A granted document is open: Markdown and text files in its folder (and below) may be read, so the links of
    /// its preview open as tabs. Not for drive roots or the profile folder itself.
    pub fn note_doc(&self, doc: &Path) {
        let Some(dir) = doc_dir_of(doc) else { return };
        let mut g = self.lock();
        if !g.doc_dirs.iter().any(|r| same(r, &dir)) {
            g.doc_dirs.push(dir);
        }
    }

    /// The canonical form of `path` when it is granted: a granted file, or anything below a granted root.
    pub fn check(&self, path: &Path) -> Result<PathBuf, PathNotGranted> {
        let c = resolve(path).ok_or(PathNotGranted)?;
        let g = self.lock();
        if g.files.contains(&key(&c)) || g.roots.iter().any(|r| inside(r, &c)) {
            Ok(c)
        } else {
            Err(PathNotGranted)
        }
    }

    /// For opening a document: `check`, or an existing Markdown/text file below the folder of an open document.
    /// A file let in that way is granted from then on, so its tab can be saved.
    pub fn check_doc_read(&self, path: &Path) -> Result<PathBuf, PathNotGranted> {
        if let Ok(c) = self.check(path) {
            return Ok(c);
        }
        let c = resolve(path).filter(|c| c.is_file() && is_document(c)).ok_or(PathNotGranted)?;
        let mut g = self.lock();
        if g.doc_dirs.iter().any(|d| inside(d, &c)) {
            g.files.insert(key(&c));
            Ok(c)
        } else {
            Err(PathNotGranted)
        }
    }

    /// A rename keeps the grant: the new name of a granted file is granted.
    pub fn rename(&self, from: &Path, to: &Path) {
        let was = resolve(from).is_some_and(|c| self.lock().files.contains(&key(&c)));
        if was {
            self.grant_file(to);
        }
    }
}

/// Grant `paths` through the app's managed state (dialogs, drops, launch arguments).
pub fn grant_paths<R: tauri::Runtime, P: AsRef<Path>>(app: &tauri::AppHandle<R>, paths: &[P]) {
    use tauri::Manager;
    if let Some(g) = app.try_state::<Grants>() {
        g.grant_all(paths);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A canonical temp folder with `doc.md` and `sibling.md` in it.
    fn folder() -> (tempfile::TempDir, PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let r = simplify(&d.path().canonicalize().unwrap());
        std::fs::write(r.join("doc.md"), "x").unwrap();
        std::fs::write(r.join("sibling.md"), "y").unwrap();
        (d, r)
    }

    #[test]
    fn a_granted_file_is_accepted() {
        let (_d, r) = folder();
        let g = Grants::default();
        g.grant_file(&r.join("doc.md"));
        assert_eq!(g.check(&r.join("doc.md")), Ok(r.join("doc.md")));
    }

    #[test]
    fn a_sibling_that_is_not_granted_is_refused() {
        let (_d, r) = folder();
        let g = Grants::default();
        g.grant_file(&r.join("doc.md"));
        assert_eq!(g.check(&r.join("sibling.md")), Err(PathNotGranted));
        assert_eq!(g.check(&r), Err(PathNotGranted));
    }

    #[test]
    fn nothing_is_granted_by_default_and_relative_paths_never_are() {
        let (_d, r) = folder();
        let g = Grants::default();
        assert_eq!(g.check(&r.join("doc.md")), Err(PathNotGranted));
        g.grant_root(&r);
        assert_eq!(g.check(Path::new("doc.md")), Err(PathNotGranted));
    }

    #[test]
    fn a_dotdot_escape_out_of_a_granted_root_is_refused() {
        let (_d, r) = folder();
        std::fs::create_dir(r.join("sub")).unwrap();
        let g = Grants::default();
        g.grant_root(&r.join("sub"));
        assert!(g.check(&r.join("sub").join("new.md")).is_ok());
        assert_eq!(g.check(&r.join("sub").join("..").join("doc.md")), Err(PathNotGranted));
        assert_eq!(g.check(&r.join("sub").join("..").join("missing.md")), Err(PathNotGranted));
        // A granted file does not open its folder either.
        let g = Grants::default();
        g.grant_file(&r.join("doc.md"));
        assert_eq!(g.check(&r.join("doc.md").join("..").join("sibling.md")), Err(PathNotGranted));
    }

    #[test]
    fn a_sibling_folder_sharing_the_roots_name_prefix_is_refused() {
        let (_d, r) = folder();
        std::fs::create_dir(r.join("notes")).unwrap();
        std::fs::create_dir(r.join("notes-private")).unwrap();
        std::fs::write(r.join("notes-private").join("p.md"), "p").unwrap();
        let g = Grants::default();
        g.grant_root(&r.join("notes"));
        assert_eq!(g.check(&r.join("notes-private").join("p.md")), Err(PathNotGranted));
    }

    #[test]
    fn a_junction_or_symlink_escape_out_of_a_granted_root_is_refused() {
        let (_d, r) = folder();
        let root = r.join("root");
        std::fs::create_dir(&root).unwrap();
        let other = tempfile::tempdir().unwrap();
        std::fs::write(other.path().join("secret.md"), "s").unwrap();
        let link = root.join("link");
        #[cfg(windows)]
        let made = std::os::windows::fs::symlink_dir(other.path(), &link).is_ok()
            || std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J", &link.to_string_lossy(), &other.path().to_string_lossy()])
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false);
        #[cfg(not(windows))]
        let made = std::os::unix::fs::symlink(other.path(), &link).is_ok();
        if !made {
            eprintln!("grants: could not create a symlink or junction here; junction escape test skipped");
            return;
        }
        let g = Grants::default();
        g.grant_root(&root);
        assert_eq!(g.check(&link.join("secret.md")), Err(PathNotGranted));
        assert_eq!(g.check(&link.join("new.md")), Err(PathNotGranted));
        assert_eq!(g.check(&link), Err(PathNotGranted));
        #[cfg(windows)]
        let _ = std::fs::remove_dir(&link);
    }

    #[cfg(windows)]
    #[test]
    fn a_case_variant_is_accepted() {
        let (_d, r) = folder();
        let g = Grants::default();
        g.grant_file(&r.join("doc.md"));
        let upper = PathBuf::from(r.join("DOC.MD").to_string_lossy().to_uppercase());
        assert!(g.check(&upper).is_ok());
        let g = Grants::default();
        g.grant_root(&PathBuf::from(r.to_string_lossy().to_uppercase()));
        assert!(g.check(&r.join("Sibling.MD")).is_ok());
    }

    #[test]
    fn save_as_to_a_new_file_from_the_dialog_is_accepted_before_and_after_it_exists() {
        let (_d, r) = folder();
        let g = Grants::default();
        let target = r.join("new name.md");
        g.grant_file(&target);
        assert_eq!(g.check(&target), Ok(target.clone()));
        std::fs::write(&target, "saved").unwrap();
        assert_eq!(g.check(&target), Ok(target.clone()));
        // Another new name in the same folder was not chosen.
        assert_eq!(g.check(&r.join("other new.md")), Err(PathNotGranted));
    }

    #[test]
    fn a_dropped_folder_or_dialog_folder_is_a_root() {
        let (_d, r) = folder();
        let g = Grants::default();
        g.grant_all(&[r.clone()]);
        assert!(g.check(&r.join("sibling.md")).is_ok());
        assert!(g.check(&r.join("deep").join("x.md")).is_err(), "a missing folder below is not resolvable");
    }

    #[test]
    fn rename_keeps_the_grant() {
        let (_d, r) = folder();
        let g = Grants::default();
        g.grant_file(&r.join("doc.md"));
        std::fs::rename(r.join("doc.md"), r.join("renamed.md")).unwrap();
        g.rename(&r.join("doc.md"), &r.join("renamed.md"));
        assert!(g.check(&r.join("renamed.md")).is_ok());
        // An ungranted file renamed elsewhere stays ungranted.
        g.rename(&r.join("sibling.md"), &r.join("sib2.md"));
        assert_eq!(g.check(&r.join("sib2.md")), Err(PathNotGranted));
    }

    #[test]
    fn the_folder_of_an_open_document_lets_its_markdown_links_be_read_and_nothing_else() {
        let (_d, r) = folder();
        let notes = r.join("notes");
        std::fs::create_dir_all(notes.join("sub")).unwrap();
        std::fs::write(notes.join("a.md"), "a").unwrap();
        std::fs::write(notes.join("b.md"), "b").unwrap();
        std::fs::write(notes.join("sub").join("c.markdown"), "c").unwrap();
        std::fs::write(notes.join("key.pem"), "k").unwrap();
        let g = Grants::default();
        g.grant_file(&notes.join("a.md"));
        g.note_doc(&notes.join("a.md"));
        assert!(g.check_doc_read(&notes.join("b.md")).is_ok());
        assert!(g.check_doc_read(&notes.join("sub").join("c.markdown")).is_ok());
        assert_eq!(g.check_doc_read(&notes.join("key.pem")), Err(PathNotGranted), "only documents");
        assert_eq!(g.check_doc_read(&r.join("doc.md")), Err(PathNotGranted), "not above the folder");
        assert_eq!(g.check_doc_read(&notes.join("missing.md")), Err(PathNotGranted), "only existing files");
        // Plain `check` (writes, folders) is not widened by the rule, but a file read through it is granted after.
        assert!(g.check(&notes.join("b.md")).is_ok());
        assert_eq!(g.check(&notes.join("sub").join("new.md")), Err(PathNotGranted));
        assert_eq!(g.check(&notes), Err(PathNotGranted));
    }

    #[test]
    fn resolve_needs_an_absolute_path_and_an_existing_parent() {
        let (_d, r) = folder();
        assert_eq!(resolve(Path::new("doc.md")), None);
        assert_eq!(resolve(&r.join("missing").join("x.md")), None);
        assert_eq!(resolve(&r.join("x.md")), Some(r.join("x.md")));
        assert_eq!(resolve(&r.join("doc.md")), Some(r.join("doc.md")));
    }

    /// Every command that takes a path from the page checks it here (or through `KnownPaths`, which only `doc_open`
    /// and `doc_save` feed, or `check_doc_path` for exports); the few that do not are listed with the reason.
    #[test]
    fn every_command_taking_a_path_checks_its_grant() {
        // name: why no grant check is needed
        const ALLOWED: [(&str, &str); 4] = [
            ("dialog_save", "default_dir only says where the dialog starts; the user's choice is what is granted"),
            ("recent_pin", "changes a flag on an entry already in the list; touches no file"),
            ("recent_remove", "drops an entry from the list; touches no file"),
            ("ai_run", "doc_path is only the key of the never-send flag in app data; refusing it would drop that guard"),
        ];
        let files = [
            include_str!("commands.rs"),
            include_str!("backstage.rs"),
            include_str!("settings.rs"),
            include_str!("themes.rs"),
            include_str!("doc/io.rs"),
            include_str!("doc/image.rs"),
            include_str!("doc/history.rs"),
            include_str!("doc/recent.rs"),
            include_str!("doc/recovery.rs"),
            include_str!("doc/watch.rs"),
            include_str!("workspace/index.rs"),
            include_str!("workspace/ops.rs"),
            include_str!("workspace/search.rs"),
            include_str!("workspace/complete.rs"),
            include_str!("suggest/mod.rs"),
            include_str!("suggest/ignores.rs"),
            include_str!("render/export_html.rs"),
            include_str!("render/export_pdf.rs"),
            include_str!("render/export_docx.rs"),
            include_str!("render/markdown.rs"),
            include_str!("render/html_to_md.rs"),
            include_str!("ai/commands.rs"),
            include_str!("platform/chrome.rs"),
            include_str!("platform/session.rs"),
        ];
        let mut seen = 0;
        for src in files {
            let code = &src[..src.find("#[cfg(test)]").unwrap_or(src.len())];
            for chunk in code.split("#[tauri::command").skip(1) {
                let open = chunk.find('{').unwrap();
                let sig = &chunk[..open];
                let name = sig.split("fn ").nth(1).and_then(|r| r.split(['(', '<']).next()).unwrap().trim().to_string();
                // The body: up to the brace that closes the function.
                let mut depth = 0;
                let mut end = chunk.len();
                for (i, c) in chunk[open..].char_indices() {
                    match c {
                        '{' => depth += 1,
                        '}' => {
                            depth -= 1;
                            if depth == 0 {
                                end = open + i;
                                break;
                            }
                        }
                        _ => {}
                    }
                }
                let body = &chunk[..end];
                let takes_path = sig.contains("PathBuf") || sig.contains("Path>") || sig.contains("ExportInput") || name == "image_save";
                if !takes_path {
                    continue;
                }
                seen += 1;
                let checked = ["grants", "Grants", "check_doc_path", "KnownPaths"].iter().any(|w| body.contains(w));
                assert!(checked || ALLOWED.iter().any(|(n, _)| *n == name), "{name} takes a path but checks no grant");
            }
        }
        assert!(seen >= 25, "only {seen} path-taking commands found: the scan is broken");
    }

}

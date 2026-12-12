//! Path grants (R131): the webview may only name files and folders that reached it from a Rust-side origin.
//!
//! Origins: the native open/save dialogs, files dropped on the window, launch arguments (first and second
//! instance), the recent list, hot-exit recovery entries, the template list, the settings file, folders opened
//! with Open folder (everything below them) and files a workspace operation made or renamed under such a folder.
//! Every IPC command that takes a path from JS checks it here and answers `PathNotGranted` otherwise.
//!
//! Paths are compared canonically (links and junctions resolved, `\\?\` dropped) and, on Windows, without regard to
//! case. A file that does not exist yet (Save as) is resolved through its existing parent folder.
//!
//! A path from the page is first filtered lexically, without touching the file system (R138/I1): device and
//! GLOBALROOT paths are refused outright, and the path must lie on the drive or `\\server\share` of something
//! already granted. Only then is it canonicalised, so naming `\\attacker\share` never opens an SMB connection.
//!
//! Links in an open document's preview (R138) may be read, never written: Markdown files below the document's folder
//! pass `check_doc_read`/`check_read` as `Access::LinkRead` and are never added to the grants.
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

/// How a document may be used.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Access {
    /// Granted: read and write.
    Granted,
    /// Reached only through a link of an open document's preview: read only. Saving it needs Save as.
    LinkRead,
}

#[derive(Default)]
struct Inner {
    /// Lexical prefixes (`c:`, `\\server\share`) of everything granted: a path elsewhere is refused unread.
    prefixes: HashSet<String>,
    /// Keys of single files.
    files: HashSet<String>,
    /// Canonical folders: everything below them is granted.
    roots: Vec<PathBuf>,
    /// Canonical folders of open documents: Markdown files below them may be read, not written (preview links).
    doc_dirs: Vec<PathBuf>,
}

/// Managed state: what the webview may name.
#[derive(Default)]
pub struct Grants(Mutex<Inner>);

/// The canonical form of an absolute `path`: an existing one with every link resolved, a missing one as its
/// existing parent's canonical form plus its name. `None` for a relative path, a name of `.` or `..`, or a
/// missing path whose parent does not exist either.
pub fn resolve(path: &Path) -> Option<PathBuf> {
    resolve_with(path, &RealFs)
}

/// What the grants ask of the file system: the real one, or a stand-in in tests (mapped drives, no access at all).
pub trait Fs {
    fn canonicalize(&self, p: &Path) -> std::io::Result<PathBuf>;
    fn is_dir(&self, p: &Path) -> bool;
    fn is_file(&self, p: &Path) -> bool;
}

pub struct RealFs;

impl Fs for RealFs {
    fn canonicalize(&self, p: &Path) -> std::io::Result<PathBuf> {
        std::fs::canonicalize(p)
    }
    fn is_dir(&self, p: &Path) -> bool {
        p.is_dir()
    }
    fn is_file(&self, p: &Path) -> bool {
        p.is_file()
    }
}

/// `resolve` through the file system given.
pub fn resolve_with(path: &Path, fs: &dyn Fs) -> Option<PathBuf> {
    if !path.is_absolute() {
        return None;
    }
    if let Ok(c) = fs.canonicalize(path) {
        return Some(simplify(&c));
    }
    if path.components().any(|c| matches!(c, Component::ParentDir | Component::CurDir)) {
        return None;
    }
    let name = path.file_name()?;
    let parent = fs.canonicalize(path.parent()?).ok()?;
    if !fs.is_dir(&parent) {
        return None;
    }
    Some(simplify(&parent).join(name))
}

/// The lexical prefix of an absolute path, worked out from its text alone: the drive (`c:`) or the share
/// (`\\server\share`), lower-case, after dropping `\\?\` and `\\?\UNC\`. `None` for device paths (`\\.\`, `\??\`),
/// `\\?\GLOBALROOT` and volume GUID paths, and anything that is not absolute.
#[cfg(windows)]
pub fn lexical_prefix(path: &Path) -> Option<String> {
    let s = path.to_string_lossy().replace('/', "\\").to_lowercase();
    let s = if let Some(rest) = s.strip_prefix(r"\\?\unc\") {
        format!(r"\\{rest}")
    } else if s.starts_with(r"\\?\globalroot") || s.starts_with(r"\\.\") || s.starts_with(r"\??\") {
        return None;
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        s
    };
    let b = s.as_bytes();
    if b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\' {
        return Some(s[..2].to_string());
    }
    let rest = s.strip_prefix(r"\\")?;
    let mut parts = rest.split('\\');
    let (server, share) = (parts.next()?, parts.next()?);
    if server.is_empty() || share.is_empty() || server == "." || server == "?" {
        return None;
    }
    Some(format!(r"\\{server}\{share}"))
}

#[cfg(not(windows))]
pub fn lexical_prefix(path: &Path) -> Option<String> {
    path.is_absolute().then(|| "/".to_string())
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

/// Extensions a preview link may open as a read-only tab through the document-folder rule: Markdown only.
fn is_markdown(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| ["md", "markdown", "mdown", "mkd"].iter().any(|x| x.eq_ignore_ascii_case(e)))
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

    /// Record the lexical prefixes of a grant: of the canonical path, and of the path as the origin gave it, which
    /// the page keeps using. They differ on a mapped network drive (`z:` vs `\\server\share`) and on a SUBST drive
    /// (`s:` vs `c:`); both must pass the lexical filter (N1).
    fn add_prefixes(g: &mut Inner, given: &Path, c: &Path) {
        for p in [lexical_prefix(given), lexical_prefix(c)].into_iter().flatten() {
            g.prefixes.insert(p);
        }
    }

    /// Grant one file (it need not exist yet: a Save as target). Paths given here come from Rust-side origins.
    pub fn grant_file(&self, path: &Path) {
        self.grant_file_with(path, &RealFs);
    }

    pub fn grant_file_with(&self, path: &Path, fs: &dyn Fs) {
        if let Some(c) = resolve_with(path, fs) {
            let mut g = self.lock();
            Self::add_prefixes(&mut g, path, &c);
            g.files.insert(key(&c));
        }
    }

    /// Grant an existing folder and everything below it.
    pub fn grant_root(&self, dir: &Path) {
        self.grant_root_with(dir, &RealFs);
    }

    pub fn grant_root_with(&self, dir: &Path, fs: &dyn Fs) {
        let Some(c) = resolve_with(dir, fs).filter(|c| fs.is_dir(c)) else { return };
        let mut g = self.lock();
        Self::add_prefixes(&mut g, dir, &c);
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

    /// A granted document is open: Markdown files in its folder (and below) may be read, not written, so the links
    /// of its preview open as tabs. Not for drive roots or the profile folder itself.
    pub fn note_doc(&self, doc: &Path) {
        let Some(dir) = doc_dir_of(doc) else { return };
        let mut g = self.lock();
        if !g.doc_dirs.iter().any(|r| same(r, &dir)) {
            g.doc_dirs.push(dir);
        }
    }

    /// True when `path` passes the lexical filter: no device path, and on the drive or share of something granted.
    /// Reads nothing from the disk or the network.
    pub fn plausible(&self, path: &Path) -> bool {
        lexical_prefix(path).is_some_and(|p| self.lock().prefixes.contains(&p))
    }

    /// The canonical form of an untrusted `path`, after the lexical filter.
    fn resolve_untrusted(&self, path: &Path, fs: &dyn Fs) -> Result<PathBuf, PathNotGranted> {
        if !self.plausible(path) {
            return Err(PathNotGranted);
        }
        resolve_with(path, fs).ok_or(PathNotGranted)
    }

    fn granted(g: &Inner, c: &Path) -> bool {
        g.files.contains(&key(c)) || g.roots.iter().any(|r| inside(r, c))
    }

    /// The canonical form of `path` when it is granted: a granted file, or anything below a granted root.
    pub fn check(&self, path: &Path) -> Result<PathBuf, PathNotGranted> {
        self.check_with(path, &RealFs)
    }

    pub fn check_with(&self, path: &Path, fs: &dyn Fs) -> Result<PathBuf, PathNotGranted> {
        let c = self.resolve_untrusted(path, fs)?;
        if Self::granted(&self.lock(), &c) {
            Ok(c)
        } else {
            Err(PathNotGranted)
        }
    }

    /// For opening a document: granted, or an existing Markdown file below the folder of an open document, which
    /// may only be read (`Access::LinkRead`) and is never added to the grants.
    pub fn check_doc_read(&self, path: &Path) -> Result<(PathBuf, Access), PathNotGranted> {
        self.check_doc_read_with(path, &RealFs)
    }

    pub fn check_doc_read_with(&self, path: &Path, fs: &dyn Fs) -> Result<(PathBuf, Access), PathNotGranted> {
        let c = self.resolve_untrusted(path, fs)?;
        let g = self.lock();
        if Self::granted(&g, &c) {
            return Ok((c, Access::Granted));
        }
        if is_markdown(&c) && g.doc_dirs.iter().any(|d| inside(d, &c)) && fs.is_file(&c) {
            Ok((c, Access::LinkRead))
        } else {
            Err(PathNotGranted)
        }
    }

    /// For commands that only read (reopen with an encoding, watching for changes, completion): either access.
    pub fn check_read(&self, path: &Path) -> Result<PathBuf, PathNotGranted> {
        self.check_doc_read(path).map(|(c, _)| c)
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

/// Stand-in file systems for tests (here and in the workspace module).
#[cfg(test)]
pub mod testfs {
    use super::Fs;
    use std::path::{Path, PathBuf};

    /// A file system that must not be touched.
    pub struct NoFs;

    impl Fs for NoFs {
        fn canonicalize(&self, p: &Path) -> std::io::Result<PathBuf> {
            panic!("the file system was touched for {}", p.display())
        }
        fn is_dir(&self, p: &Path) -> bool {
            panic!("the file system was touched for {}", p.display())
        }
        fn is_file(&self, p: &Path) -> bool {
            panic!("the file system was touched for {}", p.display())
        }
    }

    /// Drives as Windows maps them: `Z:` a network drive on `\\server\share`, `S:` a SUBST drive on `C:\real`. Both
    /// lead to the real temp folder `real`; any other path panics, so a refused path is shown to be refused unread.
    pub struct MapFs {
        pub real: PathBuf,
    }

    impl MapFs {
        /// The real path behind `p` (`Z:\x`, `\\?\UNC\server\share\x`, `S:\x`, `C:\real\x`), with the form it canonicalises to.
        fn map(&self, p: &Path) -> (PathBuf, PathBuf) {
            let s = p.to_string_lossy().to_string();
            let lower = s.to_lowercase();
            let rest = |n: usize| s[n..].trim_start_matches('\\').to_string();
            let (rest, unc) = if lower.starts_with("z:") {
                (rest(2), true)
            } else if lower.starts_with(r"\\?\unc\server\share") {
                (rest(r"\\?\unc\server\share".len()), true)
            } else if lower.starts_with(r"\\server\share") {
                (rest(r"\\server\share".len()), true)
            } else if lower.starts_with("s:") {
                (rest(2), false)
            } else if lower.starts_with(r"c:\real") {
                (rest(r"c:\real".len()), false)
            } else {
                panic!("the file system was touched for {s}")
            };
            let real = if rest.is_empty() { self.real.clone() } else { self.real.join(&rest) };
            let shown = if unc { PathBuf::from(r"\\?\UNC\server\share") } else { PathBuf::from(r"\\?\C:\real") };
            (real, if rest.is_empty() { shown } else { shown.join(rest) })
        }
    }

    impl Fs for MapFs {
        fn canonicalize(&self, p: &Path) -> std::io::Result<PathBuf> {
            let (real, shown) = self.map(p);
            std::fs::metadata(&real).map(|_| shown)
        }
        fn is_dir(&self, p: &Path) -> bool {
            self.map(p).0.is_dir()
        }
        fn is_file(&self, p: &Path) -> bool {
            self.map(p).0.is_file()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::testfs::{MapFs, NoFs};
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
    fn the_folder_of_an_open_document_lets_its_markdown_links_be_read_only() {
        let (_d, r) = folder();
        let notes = r.join("notes");
        std::fs::create_dir_all(notes.join("sub")).unwrap();
        std::fs::write(notes.join("a.md"), "a").unwrap();
        std::fs::write(notes.join("b.md"), "b").unwrap();
        std::fs::write(notes.join("sub").join("c.markdown"), "c").unwrap();
        std::fs::write(notes.join("passwords.txt"), "t").unwrap();
        std::fs::write(notes.join("key.pem"), "k").unwrap();
        let g = Grants::default();
        g.grant_file(&notes.join("a.md"));
        g.note_doc(&notes.join("a.md"));
        assert_eq!(g.check_doc_read(&notes.join("a.md")).unwrap().1, Access::Granted);
        assert_eq!(g.check_doc_read(&notes.join("b.md")).unwrap().1, Access::LinkRead);
        assert_eq!(g.check_doc_read(&notes.join("sub").join("c.markdown")).unwrap().1, Access::LinkRead);
        assert_eq!(g.check_doc_read(&notes.join("passwords.txt")), Err(PathNotGranted), "Markdown only, not txt");
        assert_eq!(g.check_doc_read(&notes.join("key.pem")), Err(PathNotGranted), "only documents");
        assert_eq!(g.check_doc_read(&r.join("doc.md")), Err(PathNotGranted), "not above the folder");
        assert_eq!(g.check_doc_read(&notes.join("missing.md")), Err(PathNotGranted), "only existing files");
        // Reading through the rule never promotes: writes, info, history, exports, recent and recovery use `check`.
        assert_eq!(g.check(&notes.join("b.md")), Err(PathNotGranted));
        assert_eq!(g.check(&notes.join("sub").join("new.md")), Err(PathNotGranted));
        assert_eq!(g.check(&notes), Err(PathNotGranted));
        // The read-only commands (reopen, watch, completion) take it.
        assert!(g.check_read(&notes.join("b.md")).is_ok());
        assert_eq!(g.check_read(&notes.join("passwords.txt")), Err(PathNotGranted));
    }

    #[cfg(windows)]
    #[test]
    fn a_file_picked_on_a_mapped_network_drive_opens_by_the_path_the_page_holds() {
        let (_d, r) = folder();
        let fs = MapFs { real: r.clone() };
        let g = Grants::default();
        // The dialog (or the recent list after a restart) hands over `Z:\\doc.md`; the page sends that back.
        g.grant_file_with(Path::new(r"Z:\doc.md"), &fs);
        assert_eq!(g.check_doc_read_with(Path::new(r"Z:\doc.md"), &fs), Ok((PathBuf::from(r"\\server\share\doc.md"), Access::Granted)));
        assert!(g.check_with(Path::new(r"z:\DOC.md"), &fs).is_ok());
        assert_eq!(g.check_with(Path::new(r"Z:\sibling.md"), &fs), Err(PathNotGranted), "only what was picked");
        // Save as to a new name on the drive, picked in the dialog.
        g.grant_file_with(Path::new(r"Z:\new.md"), &fs);
        assert!(g.check_with(Path::new(r"Z:\new.md"), &fs).is_ok());
        // Another drive is refused before anything is read (MapFs panics on it).
        assert_eq!(g.check_with(Path::new(r"Y:\doc.md"), &fs), Err(PathNotGranted));
        assert!(!g.plausible(Path::new(r"Y:\doc.md")));
    }

    #[cfg(windows)]
    #[test]
    fn a_root_on_a_mapped_or_subst_drive_accepts_its_children() {
        let (_d, r) = folder();
        std::fs::create_dir(r.join("proj")).unwrap();
        std::fs::write(r.join("proj").join("a.md"), "a").unwrap();
        let fs = MapFs { real: r.clone() };
        for (root, child) in [(r"Z:\proj", r"Z:\proj\a.md"), (r"S:\proj", r"S:\proj\a.md")] {
            let g = Grants::default();
            g.grant_root_with(Path::new(root), &fs);
            assert!(g.check_with(Path::new(child), &fs).is_ok(), "{child}");
            assert!(g.check_with(Path::new(root), &fs).is_ok(), "{root}");
            assert_eq!(g.check_with(Path::new(r"Y:\proj\a.md"), &fs), Err(PathNotGranted));
        }
        // The canonical form the tree lists works too.
        let g = Grants::default();
        g.grant_root_with(Path::new(r"Z:\proj"), &fs);
        assert!(g.check_with(Path::new(r"\\server\share\proj\a.md"), &fs).is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn a_subst_drive_file_is_granted_by_both_names() {
        let (_d, r) = folder();
        let fs = MapFs { real: r.clone() };
        let g = Grants::default();
        g.grant_file_with(Path::new(r"S:\doc.md"), &fs);
        assert!(g.check_with(Path::new(r"S:\doc.md"), &fs).is_ok());
        assert!(g.check_with(Path::new(r"C:\real\doc.md"), &fs).is_ok());
        assert_eq!(g.check_with(Path::new(r"Y:\doc.md"), &fs), Err(PathNotGranted));
    }

    #[cfg(windows)]
    #[test]
    fn unc_device_and_foreign_drive_paths_are_refused_before_any_file_system_access() {
        let (_d, r) = folder();
        let g = Grants::default();
        g.grant_root(&r);
        let drive = r.to_string_lossy()[..2].to_lowercase();
        let other = if drive == "z:" { "Y:" } else { "Z:" };
        for bad in [
            r"\\attacker.example\s\a.md".to_string(),
            r"//attacker.example/s/a.md".to_string(),
            r"\\?\UNC\attacker.example\s\a.md".to_string(),
            r"\\.\pipe\markflow".to_string(),
            r"\\?\GLOBALROOT\Device\HarddiskVolume1\a.md".to_string(),
            r"\\?\Volume{00000000-0000-0000-0000-000000000000}\a.md".to_string(),
            r"\??\C:\a.md".to_string(),
            format!(r"{other}\a.md"),
            "relative.md".to_string(),
        ] {
            let p = PathBuf::from(&bad);
            assert_eq!(g.check_with(&p, &NoFs), Err(PathNotGranted), "{bad}");
            assert_eq!(g.check_doc_read_with(&p, &NoFs), Err(PathNotGranted), "{bad}");
            assert!(!g.plausible(&p), "{bad}");
        }
        // A path on a granted drive passes the filter (and only then is canonicalised).
        assert!(g.plausible(&r.join("x.md")));
        assert!(g.plausible(&PathBuf::from(format!(r"\\?\{}", r.join("x.md").display()))));
        assert!(g.check(&r.join("doc.md")).is_ok());
    }

    #[test]
    fn nothing_is_plausible_before_anything_is_granted() {
        let (_d, r) = folder();
        let g = Grants::default();
        assert!(!g.plausible(&r.join("doc.md")));
        assert_eq!(g.check_with(&r.join("doc.md"), &NoFs), Err(PathNotGranted));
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

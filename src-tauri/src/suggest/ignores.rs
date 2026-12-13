//! Per-document suggestion ignores: rules the user turned off for one document. They live in the app data folder
//! (`<dir>/<fnv1a64 of the canonical path>.json`), never in the Markdown file. Written with the atomic writer.
use crate::doc::history::{fnv1a, normalise};
use crate::doc::io::atomic_write;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// A document cannot ignore more rules than there are rules; this only bounds a damaged or hostile file.
pub const MAX_RULES: usize = 200;
const MAX_RULE_LEN: usize = 80;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DocIgnores {
    pub rules: Vec<String>,
    /// "Never send to AI": nothing of this document goes to a provider.
    pub never_send: bool,
}

#[derive(Serialize, Deserialize)]
struct Stored {
    path: String,
    #[serde(default)]
    rules: Vec<String>,
    #[serde(default, rename = "neverSend")]
    never_send: bool,
}

pub struct IgnoreStore {
    dir: PathBuf,
}

/// The folder of the sidecar files inside the app data folder (the test base in debug runs that set it).
pub fn folder_in(base: &Path) -> PathBuf {
    base.join("suggest")
}

/// The path with symlinks and `..` resolved when the file exists; otherwise as given.
fn canonical(path: &Path) -> PathBuf {
    let c = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    // Windows hands back `\\?\C:\...`; the same file must hash the same either way.
    let s = c.to_string_lossy();
    match s.strip_prefix(r"\\?\UNC\") {
        Some(rest) => PathBuf::from(format!(r"\\{rest}")),
        None => PathBuf::from(s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()),
    }
}

fn valid_rule(rule: &str) -> bool {
    !rule.is_empty() && rule.len() <= MAX_RULE_LEN && rule.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
}

/// The rules as they are stored: valid ids only, sorted, without repeats, bounded.
pub fn clean(rules: &[String]) -> Vec<String> {
    let mut out: Vec<String> = rules.iter().filter(|r| valid_rule(r)).cloned().collect();
    out.sort();
    out.dedup();
    out.truncate(MAX_RULES);
    out
}

impl IgnoreStore {
    pub fn new(dir: PathBuf) -> Self {
        IgnoreStore { dir }
    }

    pub fn file_for(&self, path: &Path) -> PathBuf {
        self.dir.join(format!("{}.json", fnv1a(&normalise(&canonical(path)))))
    }

    pub fn get(&self, path: &Path) -> DocIgnores {
        let Ok(bytes) = std::fs::read(self.file_for(path)) else { return DocIgnores::default() };
        let Ok(stored) = serde_json::from_slice::<Stored>(&bytes) else { return DocIgnores::default() };
        DocIgnores { rules: clean(&stored.rules), never_send: stored.never_send }
    }

    /// Like `get`, but a file that exists and cannot be read or understood is an error, not "nothing stored".
    /// Used where a wrong answer would send text the user said not to send.
    pub fn try_get(&self, path: &Path) -> Result<DocIgnores, String> {
        let bytes = match std::fs::read(self.file_for(path)) {
            Ok(b) => b,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(DocIgnores::default()),
            Err(e) => return Err(e.to_string()),
        };
        let stored = serde_json::from_slice::<Stored>(&bytes).map_err(|e| e.to_string())?;
        Ok(DocIgnores { rules: clean(&stored.rules), never_send: stored.never_send })
    }

    /// Store `ignores` for `path`. An empty list removes the file. Only files under the store's folder are touched.
    pub fn set(&self, path: &Path, ignores: &DocIgnores) -> Result<DocIgnores, String> {
        let rules = clean(&ignores.rules);
        let file = self.file_for(path);
        if rules.is_empty() && !ignores.never_send {
            return match std::fs::remove_file(&file) {
                Ok(()) => Ok(DocIgnores::default()),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(DocIgnores::default()),
                Err(e) => Err(e.to_string()),
            };
        }
        std::fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        let bytes = serde_json::to_vec(&Stored { path: canonical(path).to_string_lossy().into_owned(), rules: rules.clone(), never_send: ignores.never_send }).map_err(|e| e.to_string())?;
        atomic_write(&file, &bytes).map_err(|e| e.to_string())?;
        Ok(DocIgnores { rules, never_send: ignores.never_send })
    }

    /// The file `from` is now `to` (an Explorer rename): its sidecar follows it. A sidecar already at `to` is merged
    /// (rules united, the flag OR'd), never overwritten. When either side cannot be read, nothing moves and the
    /// source stays where it is; the source is removed only after the merged destination has been written.
    /// Resolves true when a sidecar was moved.
    pub fn move_sidecar(&self, from: &Path, to: &Path) -> Result<bool, String> {
        let src_file = self.file_for(from);
        let dst_file = self.file_for(to);
        if src_file == dst_file {
            return Ok(false); // A change of letter case: the same sidecar.
        }
        match std::fs::metadata(&src_file) {
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
            Err(e) => {
                self.flag_destination(to);
                return Err(e.to_string());
            }
        }
        let src = match self.try_get(from) {
            Ok(src) => src,
            Err(e) => {
                self.flag_destination(to);
                return Err(e);
            }
        };
        let dst = self.try_get(to)?;
        let mut rules = src.rules;
        rules.extend(dst.rules);
        self.set(to, &DocIgnores { rules, never_send: src.never_send || dst.never_send })?;
        match std::fs::remove_file(&src_file) {
            Ok(()) => Ok(true),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(true),
            Err(e) => Err(e.to_string()),
        }
    }
}

impl IgnoreStore {
    /// R113: a source sidecar that exists but cannot be read may hold "never send": the file under its new name is
    /// marked never send (its own rules kept), so a rename cannot launder the flag. A destination that cannot be read
    /// is left alone: the AI gate already refuses on it.
    fn flag_destination(&self, to: &Path) {
        if let Ok(dst) = self.try_get(to) {
            if let Err(e) = self.set(to, &DocIgnores { rules: dst.rules, never_send: true }) {
                eprintln!("markflow: could not mark {} never send: {e}", to.display());
            }
        }
    }
}

#[tauri::command]
// Ignores live in app data, keyed by the path: a link-only (read) document may keep them too (R138).
pub async fn suggest_ignores_get(path: PathBuf, store: tauri::State<'_, IgnoreStore>, grants: tauri::State<'_, crate::grants::Grants>) -> Result<DocIgnores, String> {
    grants.check_read(&path).map_err(|e| e.to_string())?;
    // A file that is there but cannot be read is an error, not "nothing stored": the page must not take it for a cleared flag.
    store.try_get(&path)
}

#[tauri::command]
pub async fn suggest_ignores_set(path: PathBuf, ignores: DocIgnores, store: tauri::State<'_, IgnoreStore>, grants: tauri::State<'_, crate::grants::Grants>) -> Result<DocIgnores, String> {
    grants.check_read(&path).map_err(|e| e.to_string())?;
    store.set(&path, &ignores)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_damaged_sidecar_is_an_error_not_empty() {
        let dir = std::env::temp_dir().join(format!("mf-ig-bad-{}", std::process::id()));
        let store = IgnoreStore::new(dir.clone());
        let doc = dir.join("a.md");
        assert!(store.try_get(&doc).is_ok());
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(store.file_for(&doc), b"{broken").unwrap();
        assert!(store.try_get(&doc).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn rules(v: &[&str]) -> DocIgnores {
        DocIgnores { rules: v.iter().map(|s| s.to_string()).collect(), ..Default::default() }
    }

    #[test]
    fn the_same_file_hashes_to_one_sidecar_however_it_is_written() {
        let d = tempfile::tempdir().unwrap();
        let s = IgnoreStore::new(d.path().join("suggest"));
        let a = s.file_for(Path::new("C:/Notes/a.md"));
        assert_eq!(a, s.file_for(Path::new("c:\\notes\\A.md")));
        assert_ne!(a, s.file_for(Path::new("C:/Notes/b.md")));
        assert_eq!(a.parent().unwrap(), d.path().join("suggest"));
        let name = a.file_stem().unwrap().to_string_lossy().into_owned();
        assert_eq!(name.len(), 16);
        assert!(name.bytes().all(|b| b.is_ascii_hexdigit()));
    }

    #[test]
    fn a_real_file_and_its_verbatim_path_share_a_sidecar() {
        let d = tempfile::tempdir().unwrap();
        let doc = d.path().join("n.md");
        std::fs::write(&doc, "x").unwrap();
        let s = IgnoreStore::new(d.path().join("suggest"));
        let verbatim = std::fs::canonicalize(&doc).unwrap();
        assert_eq!(s.file_for(&doc), s.file_for(&verbatim));
    }

    #[test]
    fn rules_survive_a_round_trip_and_come_back_sorted_and_unique() {
        let d = tempfile::tempdir().unwrap();
        let s = IgnoreStore::new(d.path().join("suggest"));
        let p = Path::new("C:/n/a.md");
        assert!(s.get(p).rules.is_empty());
        let out = s.set(p, &rules(&["style.long-sentence", "hygiene.trailing-spaces", "style.long-sentence"])).unwrap();
        assert_eq!(out.rules, ["hygiene.trailing-spaces", "style.long-sentence"]);
        let fresh = IgnoreStore::new(d.path().join("suggest"));
        assert_eq!(fresh.get(p), out);
        assert!(fresh.get(Path::new("C:/n/other.md")).rules.is_empty());
    }

    #[test]
    fn an_empty_list_removes_the_file_and_nothing_else_is_left_behind() {
        let d = tempfile::tempdir().unwrap();
        let s = IgnoreStore::new(d.path().join("suggest"));
        let p = Path::new("C:/n/a.md");
        s.set(p, &rules(&["a.b"])).unwrap();
        assert!(s.file_for(p).exists());
        s.set(p, &rules(&[])).unwrap();
        assert!(!s.file_for(p).exists());
        assert_eq!(std::fs::read_dir(d.path().join("suggest")).unwrap().count(), 0);
        assert!(s.set(p, &rules(&[])).is_ok());
    }

    #[test]
    fn invalid_ids_are_dropped_and_the_list_is_bounded() {
        let d = tempfile::tempdir().unwrap();
        let s = IgnoreStore::new(d.path().join("suggest"));
        let p = Path::new("C:/n/a.md");
        let long = "x".repeat(81);
        let many: Vec<String> = (0..300).map(|i| format!("r.{i}")).collect();
        let out = s.set(p, &rules(&["ok.rule", "", "has space", "../../x", &long])).unwrap();
        assert_eq!(out.rules, ["ok.rule"]);
        assert_eq!(s.set(p, &DocIgnores { rules: many, ..Default::default() }).unwrap().rules.len(), MAX_RULES);
    }

    #[test]
    fn the_write_is_atomic_and_leaves_the_markdown_file_alone() {
        let d = tempfile::tempdir().unwrap();
        let doc = d.path().join("n.md");
        let bytes = b"# Title  \r\nsome text   \n";
        std::fs::write(&doc, bytes).unwrap();
        let before = std::fs::metadata(&doc).unwrap().modified().unwrap();
        let s = IgnoreStore::new(d.path().join("data").join("suggest"));
        s.set(&doc, &rules(&["hygiene.trailing-spaces"])).unwrap();
        s.set(&doc, &rules(&["hygiene.trailing-spaces", "style.filler"])).unwrap();
        assert_eq!(std::fs::read(&doc).unwrap(), bytes);
        assert_eq!(std::fs::metadata(&doc).unwrap().modified().unwrap(), before);
        // Only the sidecar exists in the store folder: no temp file is left.
        let names: Vec<_> = std::fs::read_dir(d.path().join("data").join("suggest")).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names.len(), 1);
        let v: serde_json::Value = serde_json::from_slice(&std::fs::read(s.file_for(&doc)).unwrap()).unwrap();
        assert_eq!(v["rules"], serde_json::json!(["hygiene.trailing-spaces", "style.filler"]));
    }

    #[test]
    fn never_send_is_kept_in_the_sidecar_with_or_without_rules() {
        let d = tempfile::tempdir().unwrap();
        let s = IgnoreStore::new(d.path().join("suggest"));
        let p = Path::new("C:/n/a.md");
        assert!(!s.get(p).never_send);
        let out = s.set(p, &DocIgnores { rules: vec![], never_send: true }).unwrap();
        assert!(out.never_send && out.rules.is_empty());
        assert!(s.file_for(p).exists());
        let fresh = IgnoreStore::new(d.path().join("suggest"));
        assert!(fresh.get(p).never_send);
        // Rules written without the flag from an older page keep working: the flag defaults to off.
        std::fs::write(fresh.file_for(p), r#"{"path":"x","rules":["a.b"]}"#).unwrap();
        let old = fresh.get(p);
        assert!(!old.never_send && old.rules == ["a.b"]);
        // Both off removes the file.
        s.set(p, &DocIgnores::default()).unwrap();
        assert!(!s.file_for(p).exists());
    }

    #[test]
    fn a_damaged_sidecar_reads_as_no_ignores() {
        let d = tempfile::tempdir().unwrap();
        let s = IgnoreStore::new(d.path().join("suggest"));
        let p = Path::new("C:/n/a.md");
        s.set(p, &rules(&["a.b"])).unwrap();
        std::fs::write(s.file_for(p), "{ nope").unwrap();
        assert!(s.get(p).rules.is_empty());
    }

    #[test]
    fn a_moved_sidecar_merges_into_one_at_the_destination_and_never_drops_the_flag() {
        let d = tempfile::tempdir().unwrap();
        let s = IgnoreStore::new(d.path().join("suggest"));
        let (a, b) = (Path::new("C:/n/a.md"), Path::new("C:/n/b.md"));
        s.set(a, &DocIgnores { rules: vec!["a.b".into()], never_send: true }).unwrap();
        s.set(b, &rules(&["c.d"])).unwrap();
        assert_eq!(s.move_sidecar(a, b), Ok(true));
        assert_eq!(s.try_get(b).unwrap(), DocIgnores { rules: vec!["a.b".into(), "c.d".into()], never_send: true });
        assert!(!s.file_for(a).exists());
        // The destination's flag is kept when the source has none.
        s.set(a, &rules(&["e.f"])).unwrap();
        assert_eq!(s.move_sidecar(a, b), Ok(true));
        assert!(s.try_get(b).unwrap().never_send);
        // Nothing to move is not an error.
        assert_eq!(s.move_sidecar(Path::new("C:/n/none.md"), b), Ok(false));
    }

    #[test]
    fn an_unreadable_side_keeps_the_source_sidecar_where_it_is() {
        let d = tempfile::tempdir().unwrap();
        let s = IgnoreStore::new(d.path().join("suggest"));
        let (a, b) = (Path::new("C:/n/a.md"), Path::new("C:/n/b.md"));
        std::fs::create_dir_all(d.path().join("suggest")).unwrap();
        std::fs::write(s.file_for(a), b"{broken").unwrap();
        assert!(s.move_sidecar(a, b).is_err());
        assert_eq!(std::fs::read(s.file_for(a)).unwrap(), b"{broken");
        // R113: the unread source may have said "never send"; the renamed file must not send in its place.
        assert_eq!(s.try_get(b).unwrap(), DocIgnores { rules: vec![], never_send: true });
        // A damaged destination: the source stays, and the destination is not overwritten.
        s.set(a, &DocIgnores { rules: vec![], never_send: true }).unwrap();
        std::fs::write(s.file_for(b), b"{bad").unwrap();
        assert!(s.move_sidecar(a, b).is_err());
        assert!(s.try_get(a).unwrap().never_send);
        assert_eq!(std::fs::read(s.file_for(b)).unwrap(), b"{bad");
    }

    #[test]
    fn the_store_lives_under_the_test_base_when_one_is_set() {
        let base = crate::base_from(Some("C:\\iso".into())).unwrap();
        assert_eq!(folder_in(&base), PathBuf::from("C:\\iso").join("MarkFlow").join("suggest"));
    }
}

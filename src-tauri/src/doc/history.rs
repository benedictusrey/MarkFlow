//! Local history: a snapshot of the document after every successful save, kept 30 days or 50 per file.
//! Layout: `<dir>/<fnv1a64 of the lowercase path>/<saved-at ms>.json`.
use super::encoding::{Enc, Eol};
use super::io::atomic_write;
use serde::{Deserialize, Serialize};
use similar::{ChangeTag, TextDiff};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_PER_FILE: usize = 50;
pub const MAX_AGE_MS: u64 = 30 * 24 * 60 * 60 * 1000;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Stored {
    path: String,
    saved_at: u64,
    encoding: String,
    bom: bool,
    eol: Eol,
    text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub saved_at: u64,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryDoc {
    pub id: String,
    pub saved_at: u64,
    pub size: u64,
    pub text: String,
}

pub struct History {
    dir: PathBuf,
}

/// Windows paths are case-insensitive and take both separators.
pub(crate) fn normalise(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/").to_lowercase()
}

/// FNV-1a, 64 bit, written out as 16 hex digits: a stable folder name for a path.
pub(crate) fn fnv1a(s: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in s.bytes() {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{h:016x}")
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

impl History {
    pub fn new(dir: PathBuf) -> Self {
        History { dir }
    }

    fn folder(&self, path: &Path) -> PathBuf {
        self.dir.join(fnv1a(&normalise(path)))
    }

    /// Snapshot ids, newest first: `(ms, file)` for every `<ms>.json` in `folder`.
    fn files(folder: &Path) -> Vec<(u64, PathBuf)> {
        let mut v: Vec<(u64, PathBuf)> = std::fs::read_dir(folder)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let p = e.path();
                if p.extension()? != "json" {
                    return None;
                }
                Some((p.file_stem()?.to_str()?.parse::<u64>().ok()?, p))
            })
            .collect();
        v.sort_by(|a, b| b.0.cmp(&a.0));
        v
    }

    /// Store a snapshot taken at `now` (ms) and prune the folder. Returns the snapshot id.
    pub fn record_at(&self, path: &Path, text: &str, enc: &Enc, bom: bool, eol: Eol, now: u64) -> std::io::Result<String> {
        let folder = self.folder(path);
        std::fs::create_dir_all(&folder)?;
        let mut at = now;
        while folder.join(format!("{at}.json")).exists() {
            at += 1;
        }
        let stored = Stored {
            path: path.to_string_lossy().into_owned(),
            saved_at: at,
            encoding: enc.label().to_string(),
            bom,
            eol,
            text: text.to_string(),
        };
        let bytes = serde_json::to_vec(&stored).map_err(std::io::Error::other)?;
        atomic_write(&folder.join(format!("{at}.json")), &bytes).map_err(|e| std::io::Error::other(e.to_string()))?;
        for (i, (ms, file)) in Self::files(&folder).into_iter().enumerate() {
            if i >= MAX_PER_FILE || now.saturating_sub(ms) > MAX_AGE_MS {
                let _ = std::fs::remove_file(file);
            }
        }
        Ok(format!("{}/{at}", folder.file_name().and_then(|n| n.to_str()).unwrap_or_default()))
    }

    /// A renamed file keeps its history: the snapshots move to the folder of the new path (nothing is overwritten).
    pub fn rename(&self, from: &Path, to: &Path) {
        let (a, b) = (self.folder(from), self.folder(to));
        if a != b && a.is_dir() && !b.exists() {
            let _ = std::fs::rename(a, b);
        }
    }

    /// After an automatic save: the snapshot it made goes again when there is one from the last five minutes, so a minute
    /// of AutoSave does not push out the versions of last week.
    pub fn thin(&self, path: &Path) {
        if let [(new, file), (old, _), ..] = Self::files(&self.folder(path)).as_slice() {
            if new.saturating_sub(*old) < 5 * 60 * 1000 {
                let _ = std::fs::remove_file(file);
            }
        }
    }

    /// Record a snapshot after a successful save. A failure is logged and never fails the save.
    pub fn record(&self, path: &Path, text: &str, enc: &Enc, bom: bool, eol: Eol) {
        if let Err(e) = self.record_at(path, text, enc, bom, eol, now_ms()) {
            eprintln!("markflow: could not record history for {}: {e}", path.display());
        }
    }

    fn load(file: &Path) -> Option<Stored> {
        serde_json::from_slice(&std::fs::read(file).ok()?).ok()
    }

    /// Snapshots of `path`, newest first.
    pub fn list(&self, path: &Path) -> Vec<HistoryEntry> {
        let folder = self.folder(path);
        let name = folder.file_name().and_then(|n| n.to_str()).unwrap_or_default().to_string();
        Self::files(&folder)
            .into_iter()
            .filter_map(|(ms, file)| {
                let s = Self::load(&file)?;
                Some(HistoryEntry { id: format!("{name}/{ms}"), saved_at: s.saved_at, size: s.text.len() as u64 })
            })
            .collect()
    }

    pub fn read(&self, id: &str) -> Result<HistoryDoc, String> {
        let (hash, ms) = id.split_once('/').ok_or("bad history id")?;
        if hash.len() != 16 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) || ms.is_empty() || !ms.bytes().all(|b| b.is_ascii_digit()) {
            return Err("bad history id".into());
        }
        let s = Self::load(&self.dir.join(hash).join(format!("{ms}.json"))).ok_or("that snapshot no longer exists")?;
        Ok(HistoryDoc { id: id.to_string(), saved_at: s.saved_at, size: s.text.len() as u64, text: s.text })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DiffKind {
    Same,
    Add,
    Del,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DiffLine {
    pub kind: DiffKind,
    pub text: String,
}

/// Line diff of `old` against `new`, in document order.
pub fn diff_lines_sync(old: &str, new: &str) -> Vec<DiffLine> {
    TextDiff::from_lines(old, new)
        .iter_all_changes()
        .map(|c| DiffLine {
            kind: match c.tag() {
                ChangeTag::Equal => DiffKind::Same,
                ChangeTag::Insert => DiffKind::Add,
                ChangeTag::Delete => DiffKind::Del,
            },
            text: c.value().trim_end_matches(['\n', '\r']).to_string(),
        })
        .collect()
}

#[tauri::command]
pub async fn diff_lines(old: String, new: String) -> Vec<DiffLine> {
    diff_lines_sync(&old, &new)
}

#[tauri::command]
pub async fn history_list(path: PathBuf, history: tauri::State<'_, History>, grants: tauri::State<'_, crate::grants::Grants>) -> Result<Vec<HistoryEntry>, String> {
    grants.check(&path).map_err(|e| e.to_string())?;
    Ok(history.list(&path))
}

#[tauri::command]
pub async fn history_read(id: String, history: tauri::State<'_, History>) -> Result<HistoryDoc, String> {
    history.read(&id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::encoding::{Enc, Eol};
    use std::path::Path;

    const DAY: u64 = 24 * 60 * 60 * 1000;

    fn rec(h: &History, path: &str, text: &str, at: u64) -> String {
        h.record_at(Path::new(path), text, &Enc::Utf8, false, Eol::Lf, at).unwrap()
    }

    #[test]
    fn automatic_saves_keep_one_version_in_five_minutes() {
        let d = tempfile::tempdir().unwrap();
        let h = History::new(d.path().to_path_buf());
        let p = Path::new("C:/a.md");
        let start = now_ms();
        for (after, kept) in [(0, 1), (1_000, 1), (299_000, 1), (300_000, 2), (301_000, 2)] {
            h.record_at(p, "x", &Enc::Utf8, false, Eol::Lf, start + after).unwrap();
            h.thin(p);
            assert_eq!(h.list(p).len(), kept, "{after}");
        }
    }

    #[test]
    fn keeps_the_fifty_newest_snapshots() {
        let d = tempfile::tempdir().unwrap();
        let h = History::new(d.path().join("history"));
        for i in 0..60u64 {
            rec(&h, "C:/n/a.md", &format!("v{i}"), 1_000_000 + i * 1000);
        }
        let list = h.list(Path::new("C:/n/a.md"));
        assert_eq!(list.len(), 50);
        assert_eq!(list[0].saved_at, 1_000_000 + 59 * 1000);
        assert_eq!(list[49].saved_at, 1_000_000 + 10 * 1000);
        assert_eq!(h.read(&list[0].id).unwrap().text, "v59");
    }

    #[test]
    fn drops_snapshots_older_than_thirty_days() {
        let d = tempfile::tempdir().unwrap();
        let h = History::new(d.path().join("history"));
        let t0 = 100 * DAY;
        rec(&h, "C:/n/a.md", "old", t0);
        rec(&h, "C:/n/a.md", "mid", t0 + 20 * DAY);
        rec(&h, "C:/n/a.md", "new", t0 + 31 * DAY);
        let texts: Vec<String> = h.list(Path::new("C:/n/a.md")).iter().map(|e| h.read(&e.id).unwrap().text).collect();
        assert_eq!(texts, vec!["new", "mid"]);
    }

    #[test]
    fn files_are_kept_apart_and_matched_case_insensitively() {
        let d = tempfile::tempdir().unwrap();
        let h = History::new(d.path().join("history"));
        rec(&h, "C:/n/a.md", "a", 5000);
        rec(&h, "C:/n/b.md", "b", 5000);
        assert_eq!(h.list(Path::new("C:/n/a.md")).len(), 1);
        assert_eq!(h.list(Path::new("c:\\N\\A.md")).len(), 1);
        assert_eq!(h.list(Path::new("C:/n/none.md")).len(), 0);
    }

    #[test]
    fn two_saves_in_the_same_millisecond_both_survive() {
        let d = tempfile::tempdir().unwrap();
        let h = History::new(d.path().join("history"));
        rec(&h, "C:/n/a.md", "one", 7000);
        rec(&h, "C:/n/a.md", "two", 7000);
        assert_eq!(h.list(Path::new("C:/n/a.md")).len(), 2);
    }

    #[test]
    fn snapshot_file_holds_the_documented_fields() {
        let d = tempfile::tempdir().unwrap();
        let h = History::new(d.path().join("history"));
        let id = rec(&h, "C:/n/a.md", "héllo", 9000);
        let file = d.path().join("history").join(format!("{id}.json"));
        let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap();
        assert_eq!(v["path"], "C:/n/a.md");
        assert_eq!(v["saved_at"], 9000);
        assert_eq!(v["encoding"], "utf-8");
        assert_eq!(v["bom"], false);
        assert_eq!(v["eol"], "lf");
        assert_eq!(v["text"], "héllo");
        assert_eq!(h.list(Path::new("C:/n/a.md"))[0].size, "héllo".len() as u64);
    }

    #[test]
    fn read_rejects_ids_that_escape_the_history_folder() {
        let d = tempfile::tempdir().unwrap();
        let h = History::new(d.path().join("history"));
        assert!(h.read("../../secret").is_err());
        assert!(h.read("zz/1").is_err());
    }

    #[test]
    fn an_unwritable_history_folder_is_an_error_not_a_panic() {
        let d = tempfile::tempdir().unwrap();
        let blocker = d.path().join("history");
        std::fs::write(&blocker, "a file where the folder should be").unwrap();
        let h = History::new(blocker);
        assert!(h.record_at(Path::new("C:/n/a.md"), "x", &Enc::Utf8, false, Eol::Lf, 1).is_err());
    }

    #[test]
    fn diff_lines_marks_same_added_and_removed_lines() {
        let out = diff_lines_sync("one\ntwo\nthree\n", "one\n2\nthree\nfour\n");
        let flat: Vec<(&str, &str)> = out
            .iter()
            .map(|l| (match l.kind { DiffKind::Same => "same", DiffKind::Add => "add", DiffKind::Del => "del" }, l.text.as_str()))
            .collect();
        assert_eq!(flat, vec![("same", "one"), ("del", "two"), ("add", "2"), ("same", "three"), ("add", "four")]);
    }
}

//! Hot exit: the set of unsaved documents is kept in memory and written to `session.json` after
//! the app has been idle for a while (or, under continuous typing, after the maximum wait), and
//! immediately on exit, on Windows shutdown and before a (re)loaded page lists what to recover.
//!
//! A `session.json` that exists and cannot be read or understood is never deleted (F3): it is moved aside to
//! `session.unread-<ms>.json` and reported. If even that fails, the file is held: nothing removes or replaces it.
use super::encoding::Eol;
use super::io::atomic_write;
use crate::grants::Grants;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

/// How long the document set must stay unchanged before it is written.
pub const IDLE_WRITE: Duration = Duration::from_secs(5);
/// The longest an unwritten set waits, however often it changes (F4).
pub const MAX_WAIT: Duration = Duration::from_secs(30);

/// One unsaved document. A field added after v1.0 must carry `#[serde(default)]`, so a snapshot written by an older
/// version still reads (F3).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotDoc {
    pub id: String,
    pub path: Option<PathBuf>,
    pub name: String,
    pub text: String,
    pub encoding: String,
    #[serde(default)]
    pub bom: bool,
    pub eol: Eol,
    #[serde(default)]
    pub saved_mtime: Option<i64>,
}

type MoveAside = Box<dyn Fn(&Path, &Path) -> std::io::Result<()> + Send>;

#[derive(Default)]
struct State {
    docs: Option<Vec<SnapshotDoc>>,
    /// True when `docs` has not been written yet.
    dirty: bool,
    last_push: Option<Instant>,
    /// When the oldest unwritten push arrived.
    first_unwritten: Option<Instant>,
    stop: bool,
    /// `session.json` could not be read and could not be moved aside: it must not be removed or replaced.
    held: bool,
    /// How a file is moved aside (a rename; tests replace it).
    move_aside: Option<MoveAside>,
}

struct Inner {
    file: PathBuf,
    delay: Duration,
    max_wait: Duration,
    state: Mutex<State>,
    wake: Condvar,
}

impl Inner {
    /// Move the unread session file to `session.unread-<ms>.json`; the new path.
    fn move_aside(&self, st: &State) -> std::io::Result<PathBuf> {
        let dir = self.file.parent().unwrap_or(Path::new("."));
        let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let mut to = dir.join(format!("session.unread-{ms}.json"));
        let mut n = 2;
        while to.exists() {
            to = dir.join(format!("session.unread-{ms}-{n}.json"));
            n += 1;
        }
        match &st.move_aside {
            Some(f) => f(&self.file, &to)?,
            None => std::fs::rename(&self.file, &to)?,
        }
        Ok(to)
    }

    /// A held file may be moved aside by now; true when the session file is free to be written or removed.
    fn release(&self, st: &mut State) -> bool {
        if !st.held {
            return true;
        }
        match self.move_aside(st) {
            Ok(_) => {
                st.held = false;
                true
            }
            Err(e) => {
                eprintln!("markflow: the unread recovery snapshot is still in use, so it is left alone: {e}");
                false
            }
        }
    }

    fn write(&self, st: &mut State, docs: &[SnapshotDoc]) {
        if !self.release(st) {
            return;
        }
        if docs.is_empty() {
            let _ = std::fs::remove_file(&self.file);
            return;
        }
        let Ok(bytes) = serde_json::to_vec(docs) else { return };
        if let Some(dir) = self.file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Err(e) = atomic_write(&self.file, &bytes) {
            eprintln!("markflow: could not write the recovery snapshot: {e}");
        }
    }

    /// Write the pending set, if any. The lock is held by the caller across the write, so a clear() cannot slip in
    /// between and have the file recreated after a clean quit.
    fn write_pending(&self, st: &mut State) {
        if st.dirty {
            st.dirty = false;
            st.first_unwritten = None;
            let docs = st.docs.clone().unwrap_or_default();
            self.write(st, &docs);
        }
    }
}

#[derive(Clone)]
pub struct Recovery {
    inner: Arc<Inner>,
}

impl Recovery {
    /// `dir` holds `session.json`; `delay` is the idle time before a push is written.
    pub fn new(dir: PathBuf, delay: Duration) -> Self {
        Self::with_max_wait(dir, delay, MAX_WAIT)
    }

    /// As `new`; a set that keeps changing is written at the latest `max_wait` after its first unwritten push.
    pub fn with_max_wait(dir: PathBuf, delay: Duration, max_wait: Duration) -> Self {
        let inner = Arc::new(Inner { file: dir.join("session.json"), delay, max_wait, state: Mutex::new(State::default()), wake: Condvar::new() });
        let worker = Arc::downgrade(&inner);
        std::thread::spawn(move || loop {
            let Some(inner) = worker.upgrade() else { return };
            let Ok(mut st) = inner.state.lock() else { return };
            if st.stop {
                return;
            }
            let wait = match (st.dirty, st.last_push, st.first_unwritten) {
                (true, Some(last), first) => {
                    let idle = inner.delay.saturating_sub(last.elapsed());
                    first.map_or(idle, |f| idle.min(inner.max_wait.saturating_sub(f.elapsed())))
                }
                _ => Duration::from_secs(3600),
            };
            if st.dirty && wait.is_zero() {
                inner.write_pending(&mut st);
                drop(st);
                continue;
            }
            // Wake at least once a second so a dropped Recovery lets the worker end.
            let (guard, _) = inner.wake.wait_timeout(st, wait.min(Duration::from_secs(1))).unwrap_or_else(|e| e.into_inner());
            drop(guard);
        });
        Recovery { inner }
    }

    /// Replace the set of unsaved documents. Written once no push has arrived for the idle delay, or once the
    /// maximum wait has passed since the first push that is not written yet.
    pub fn push(&self, docs: Vec<SnapshotDoc>) {
        if let Ok(mut st) = self.inner.state.lock() {
            let now = Instant::now();
            if !st.dirty {
                st.first_unwritten = Some(now);
            }
            st.docs = Some(docs);
            st.dirty = true;
            st.last_push = Some(now);
        }
        self.inner.wake.notify_all();
    }

    /// Write any unwritten set now. Does nothing when nothing was pushed since the last write, so the
    /// previous session's file survives until this session has something to say.
    pub fn flush(&self) {
        let Ok(mut st) = self.inner.state.lock() else { return };
        self.inner.write_pending(&mut st);
    }

    /// `flush` for the panic hook (R101: release builds abort on a panic). Never waits: the panicking thread may hold
    /// the lock, and then the set it was writing is lost rather than the process hanging.
    pub fn try_flush(&self) {
        let Ok(mut st) = self.inner.state.try_lock() else { return };
        self.inner.write_pending(&mut st);
    }

    /// The saved set. A missing file is an empty set; a file that cannot be read or understood is an error naming
    /// where its bytes are now (moved aside, or left in place and held).
    pub fn list(&self) -> Result<Vec<SnapshotDoc>, String> {
        let mut st = self.inner.state.lock().map_err(|_| "recovery lock poisoned".to_string())?;
        let file = &self.inner.file;
        let problem = match std::fs::read(file) {
            Ok(bytes) => match serde_json::from_slice::<Vec<SnapshotDoc>>(&bytes) {
                Ok(docs) => return Ok(docs),
                Err(e) => e.to_string(),
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => e.to_string(),
        };
        eprintln!("markflow: the recovery snapshot could not be read ({problem})");
        match self.inner.move_aside(&st) {
            Ok(kept) => Err(kept.display().to_string()),
            Err(_) => {
                st.held = true;
                Err(file.display().to_string())
            }
        }
    }

    /// Delete the saved session and drop anything waiting to be written. A held (unread) file stays.
    pub fn clear(&self) {
        if let Ok(mut st) = self.inner.state.lock() {
            st.dirty = false;
            st.first_unwritten = None;
            st.docs = Some(Vec::new());
            if self.inner.release(&mut st) {
                let _ = std::fs::remove_file(&self.inner.file);
            }
        }
    }
}

impl Drop for Inner {
    fn drop(&mut self) {
        if let Ok(mut st) = self.state.lock() {
            st.stop = true;
        }
    }
}

/// A snapshot keeps the path of a document only when that path is granted: the next session grants what it
/// recovers (R131), so an ungranted path here would be laundered into a grant. Such a document comes back untitled.
pub fn granted_only(mut docs: Vec<SnapshotDoc>, grants: &Grants) -> Vec<SnapshotDoc> {
    for d in &mut docs {
        if d.path.as_deref().is_some_and(|p| grants.check(p).is_err()) {
            d.path = None;
        }
    }
    docs
}

/// The recovered documents, their paths granted. What a page pushed and has not been written yet is written first:
/// a reloaded page lists the set the page before it pushed last (F1).
pub fn list_granted(recovery: &Recovery, grants: &Grants) -> Result<Vec<SnapshotDoc>, String> {
    recovery.flush();
    let docs = recovery.list()?;
    for p in docs.iter().filter_map(|d| d.path.as_deref()) {
        grants.grant_file(p);
    }
    Ok(docs)
}

#[tauri::command]
pub async fn recovery_push(docs: Vec<SnapshotDoc>, recovery: tauri::State<'_, Recovery>, grants: tauri::State<'_, Grants>) -> Result<(), String> {
    recovery.push(granted_only(docs, &grants));
    Ok(())
}

#[tauri::command]
pub async fn recovery_flush(recovery: tauri::State<'_, Recovery>) -> Result<(), String> {
    recovery.flush();
    Ok(())
}

/// Rejects with the path of the unread snapshot when the last session's file could not be read.
#[tauri::command]
pub async fn recovery_list(recovery: tauri::State<'_, Recovery>, grants: tauri::State<'_, Grants>) -> Result<Vec<SnapshotDoc>, String> {
    list_granted(&recovery, &grants)
}

#[tauri::command]
pub async fn recovery_clear(recovery: tauri::State<'_, Recovery>) -> Result<(), String> {
    recovery.clear();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::encoding::Eol;
    use std::time::Duration;

    fn snap(id: &str, text: &str) -> SnapshotDoc {
        SnapshotDoc {
            id: id.into(),
            path: None,
            name: "Untitled".into(),
            text: text.into(),
            encoding: "utf-8".into(),
            bom: false,
            eol: Eol::Lf,
            saved_mtime: None,
        }
    }

    fn sleep(ms: u64) {
        std::thread::sleep(Duration::from_millis(ms));
    }

    #[test]
    fn push_flush_list_round_trip_and_clear() {
        let d = tempfile::tempdir().unwrap();
        let r = Recovery::new(d.path().join("recovery"), Duration::from_secs(60));
        let mut with_path = snap("d2", "# Doc\r\nbody");
        with_path.path = Some("C:/n/a.md".into());
        with_path.saved_mtime = Some(1234);
        with_path.eol = Eol::Crlf;
        r.push(vec![snap("d1", "typed text, unsaved"), with_path.clone()]);
        assert!(r.list().unwrap().is_empty(), "nothing is written before the idle delay");
        r.flush();
        let got = r.list().unwrap();
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].text, "typed text, unsaved");
        assert_eq!(got[1], with_path);
        r.clear();
        assert!(r.list().unwrap().is_empty());
        assert!(!d.path().join("recovery").join("session.json").exists());
    }

    #[test]
    fn writes_only_after_the_idle_delay_and_restarts_it_on_each_push() {
        let d = tempfile::tempdir().unwrap();
        let r = Recovery::new(d.path().join("recovery"), Duration::from_millis(400));
        r.push(vec![snap("d1", "a")]);
        sleep(250);
        r.push(vec![snap("d1", "ab")]);
        sleep(250);
        // 500 ms after the first push but only 250 ms after the second: still waiting.
        assert!(r.list().unwrap().is_empty());
        sleep(700);
        let got = r.list().unwrap();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].text, "ab");
    }

    #[test]
    fn an_empty_set_removes_the_session_file() {
        let d = tempfile::tempdir().unwrap();
        let r = Recovery::new(d.path().join("recovery"), Duration::from_secs(60));
        r.push(vec![snap("d1", "a")]);
        r.flush();
        assert_eq!(r.list().unwrap().len(), 1);
        r.push(vec![]);
        r.flush();
        assert!(r.list().unwrap().is_empty());
    }

    #[test]
    fn flush_without_a_push_leaves_the_previous_session_alone() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().join("recovery");
        let first = Recovery::new(dir.clone(), Duration::from_secs(60));
        first.push(vec![snap("d1", "from the crashed run")]);
        first.flush();
        let second = Recovery::new(dir, Duration::from_secs(60));
        second.flush();
        assert_eq!(second.list().unwrap()[0].text, "from the crashed run");
    }

    #[test]
    fn clear_stops_a_pending_write_from_resurrecting_the_file() {
        let d = tempfile::tempdir().unwrap();
        let r = Recovery::new(d.path().join("recovery"), Duration::from_millis(100));
        r.push(vec![snap("d1", "a")]);
        r.clear();
        r.flush();
        sleep(400);
        assert!(r.list().unwrap().is_empty());
    }

    #[test]
    fn a_missing_session_file_lists_as_empty() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(Recovery::new(d.path().join("recovery"), Duration::from_secs(1)).list(), Ok(vec![]));
    }

    /// F3: a session file that cannot be understood is an error, and its bytes are moved aside, never deleted: not by
    /// the empty set the next page pushes, and not by a clean quit's clear().
    #[test]
    fn a_corrupt_session_file_is_an_error_and_its_bytes_are_kept() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().join("recovery");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("session.json"), "{not json").unwrap();
        let r = Recovery::new(dir.clone(), Duration::from_millis(50));
        let kept = r.list().expect_err("a corrupt file is not 'nothing to recover'");
        assert!(kept.contains("session.unread-"), "the error names where the file went: {kept}");
        assert_eq!(std::fs::read(&kept).unwrap(), b"{not json");
        r.push(vec![]);
        sleep(300);
        r.flush();
        r.clear();
        let unread: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with("session.unread-")).collect();
        assert_eq!(unread.len(), 1);
        assert_eq!(std::fs::read(unread[0].path()).unwrap(), b"{not json");
    }

    /// F3: when the unreadable file cannot even be moved aside (held open by another program), nothing deletes or
    /// replaces it: not an empty push, not a later set, not clear().
    #[test]
    fn a_session_file_that_cannot_be_moved_aside_is_never_deleted_or_replaced() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().join("recovery");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("session.json"), "{not json").unwrap();
        let r = Recovery::new(dir.clone(), Duration::from_secs(3600));
        r.inner.state.lock().unwrap().move_aside = Some(Box::new(|_, _| Err(std::io::Error::other("in use"))));
        assert!(r.list().is_err());
        r.push(vec![]);
        r.flush();
        r.push(vec![snap("d1", "new")]);
        r.flush();
        r.clear();
        assert_eq!(std::fs::read(dir.join("session.json")).unwrap(), b"{not json");
    }

    /// F1: a reloaded page asks for the recovered set before the old page's last push reached the disk: listing
    /// writes what is pending first, so nothing pushed is lost to the reload.
    #[test]
    fn listing_writes_the_pending_set_first() {
        let d = tempfile::tempdir().unwrap();
        let r = Recovery::new(d.path().join("recovery"), Duration::from_secs(3600));
        r.push(vec![snap("d1", "typed just before the reload")]);
        let got = list_granted(&r, &Grants::default()).unwrap();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].text, "typed just before the reload");
    }

    /// F4: a writer who never pauses for the idle delay is still snapshotted, at the latest after the maximum wait.
    #[test]
    fn continuous_pushes_are_written_after_the_maximum_wait() {
        let d = tempfile::tempdir().unwrap();
        let r = Recovery::with_max_wait(d.path().join("recovery"), Duration::from_millis(400), Duration::from_millis(900));
        let start = std::time::Instant::now();
        let mut n = 0;
        while start.elapsed() < Duration::from_millis(1800) {
            n += 1;
            r.push(vec![snap("d1", &format!("typing {n}"))]);
            sleep(100);
        }
        assert!(r.list().unwrap().first().is_some_and(|s| s.text.starts_with("typing")), "written while the pushes never paused");
    }

    #[test]
    fn only_granted_paths_are_kept_and_recovered_paths_are_granted() {
        let d = tempfile::tempdir().unwrap();
        let (mine, other) = (d.path().join("mine.md"), d.path().join("other.md"));
        std::fs::write(&mine, "m").unwrap();
        let g = Grants::default();
        g.grant_file(&mine);
        let mut a = snap("a", "x");
        a.path = Some(mine.clone());
        let mut b = snap("b", "y");
        b.path = Some(other.clone());
        let kept = granted_only(vec![a, b, snap("c", "z")], &g);
        assert_eq!(kept[0].path.as_deref(), Some(mine.as_path()));
        assert_eq!(kept[1].path, None, "an ungranted path is dropped, the text kept");
        assert_eq!(kept[1].text, "y");
        let r = Recovery::new(d.path().join("recovery"), Duration::from_secs(60));
        r.push(kept);
        r.flush();
        let next = Grants::default();
        assert_eq!(list_granted(&r, &next).unwrap().len(), 3);
        assert!(next.check(&mine).is_ok());
        assert!(next.check(&other).is_err());
    }

    #[test]
    fn a_link_opened_document_comes_back_untitled_not_granted() {
        let d = tempfile::tempdir().unwrap();
        let (doc, linked) = (d.path().join("doc.md"), d.path().join("linked.md"));
        std::fs::write(&doc, "d").unwrap();
        std::fs::write(&linked, "l").unwrap();
        let g = Grants::default();
        g.grant_file(&doc);
        g.note_doc(&doc);
        assert!(g.check_read(&linked).is_ok());
        let mut s = snap("a", "edited");
        s.path = Some(linked.clone());
        let kept = granted_only(vec![s], &g);
        assert_eq!((kept[0].path.as_ref(), kept[0].text.as_str()), (None, "edited"));
    }


    #[test]
    fn try_flush_writes_what_is_pending_and_never_waits_for_the_lock() {
        let d = tempfile::tempdir().unwrap();
        let r = Recovery::new(d.path().to_path_buf(), Duration::from_secs(3600));
        r.push(vec![snap("a", "unsaved")]);
        {
            let _held = r.inner.state.lock().unwrap();
            r.try_flush(); // returns at once
        }
        assert!(r.list().unwrap().is_empty());
        // The worker holds the lock for an instant as it starts, and a try at that instant writes nothing.
        for _ in 0..100 {
            r.try_flush();
            if !r.list().unwrap().is_empty() {
                break;
            }
            sleep(10);
        }
        assert_eq!(r.list().unwrap().len(), 1);
    }

}

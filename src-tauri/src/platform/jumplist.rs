//! The taskbar Jump List: pinned and recent files from the recent list, plus the tasks "New document" and "Open…".
//!
//! Every item starts `markflow.exe` with arguments. A file item passes the file's path, which arrives as a launch
//! argument (or, with the app already running, through the single-instance plugin): both are Rust-side grant
//! origins (R131), so the Jump List adds no new way in. The tasks pass a flag (`--new`, `--open-dialog`) that
//! `paths_from_args` ignores and `task_from_args` reads.
//!
//! Building the list is pure (tested here); writing it goes through `Sink`, which on Windows is
//! `ICustomDestinationList`.
use crate::doc::recent::{Entry, Recent};
use std::path::Path;

pub const NEW_FLAG: &str = "--new";
pub const OPEN_FLAG: &str = "--open-dialog";

/// What a task item asks the app to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Task {
    New,
    Open,
}

/// Sent to the page when a second launch carries a task.
pub const TASK_EVENT: &str = "app://jump-task";

/// The task this launch was started with (a Jump List task), for the page to run once it is ready. Handed out once:
/// a page that loads again (a reload) must not open a second new document or dialog (T24b M2).
#[tauri::command]
pub fn startup_task() -> Option<Task> {
    static TAKEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    take_task_once(&TAKEN, std::env::args().skip(1))
}

/// The task named in `args` the first time it is asked for; `None` every time after.
pub fn take_task_once<I: IntoIterator<Item = String>>(taken: &std::sync::atomic::AtomicBool, args: I) -> Option<Task> {
    if taken.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return None;
    }
    task_from_args(args)
}

/// The task named on a command line, if any (the last one wins).
pub fn task_from_args<I: IntoIterator<Item = String>>(args: I) -> Option<Task> {
    args.into_iter().fold(None, |found, a| match a.as_str() {
        NEW_FLAG => Some(Task::New),
        OPEN_FLAG => Some(Task::Open),
        _ => found,
    })
}

/// The words the Jump List shows, from the app's string catalogue (the same one `t()` reads).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Labels {
    pub new_doc: String,
    pub open: String,
    pub pinned: String,
    pub recent: String,
}

impl Labels {
    pub fn from_catalogue() -> Self {
        Self::from_json(include_str!("../../../src/lib/i18n/en.json"))
    }

    fn from_json(json: &str) -> Self {
        let map: std::collections::HashMap<String, String> = serde_json::from_str(json).unwrap_or_default();
        let get = |k: &str| map.get(k).cloned().unwrap_or_else(|| k.to_string());
        Self { new_doc: get("jumplist.new"), open: get("jumplist.open"), pinned: get("jumplist.pinned"), recent: get("jumplist.recent") }
    }
}

/// One entry: what it shows and the arguments `markflow.exe` is started with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Link {
    pub title: String,
    pub args: String,
    /// The tooltip: a file's full path.
    pub tooltip: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Category {
    pub name: String,
    pub links: Vec<Link>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JumpList {
    pub categories: Vec<Category>,
    pub tasks: Vec<Link>,
}

/// Quote one argument the way `CommandLineToArgvW` (and Rust's `std::env::args`) reads it back.
pub fn quote_arg(arg: &str) -> String {
    let mut out = String::from("\"");
    let mut slashes = 0usize;
    for c in arg.chars() {
        match c {
            '\\' => slashes += 1,
            '"' => {
                out.push_str(&"\\".repeat(slashes * 2 + 1));
                out.push('"');
                slashes = 0;
                continue;
            }
            _ => {}
        }
        if c != '\\' {
            out.push_str(&"\\".repeat(slashes));
            slashes = 0;
            out.push(c);
        }
    }
    out.push_str(&"\\".repeat(slashes * 2));
    out.push('"');
    out
}

fn file_link(e: &Entry) -> Link {
    let title = e.path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| e.path.to_string_lossy().into_owned());
    let path = e.path.to_string_lossy();
    Link { title, args: quote_arg(&path), tooltip: path.into_owned() }
}

/// The Jump List for a recent list: pinned files, then the other recent files, `slots` items at most in all
/// (what Windows has room for), files that no longer exist and those the user removed from the Jump List left out.
pub fn build(recent: &Recent, labels: &Labels, slots: usize, removed: &[String]) -> JumpList {
    let shown = |e: &&Entry| e.exists && !removed.iter().any(|r| same_path(r, &e.path));
    let pinned: Vec<Link> = recent.files.iter().filter(|e| e.pinned).filter(shown).take(slots).map(file_link).collect();
    let others: Vec<Link> = recent.files.iter().filter(|e| !e.pinned).filter(shown).take(slots.saturating_sub(pinned.len())).map(file_link).collect();
    let mut categories = Vec::new();
    if !pinned.is_empty() {
        categories.push(Category { name: labels.pinned.clone(), links: pinned });
    }
    if !others.is_empty() {
        categories.push(Category { name: labels.recent.clone(), links: others });
    }
    let tasks = vec![
        Link { title: labels.new_doc.clone(), args: NEW_FLAG.into(), tooltip: labels.new_doc.clone() },
        Link { title: labels.open.clone(), args: OPEN_FLAG.into(), tooltip: labels.open.clone() },
    ];
    JumpList { categories, tasks }
}

fn same_path(a: &str, b: &Path) -> bool {
    let b = b.to_string_lossy();
    if cfg!(windows) {
        a.eq_ignore_ascii_case(&b) || a.to_lowercase() == b.to_lowercase()
    } else {
        a == b
    }
}

/// Where the list goes. Windows: `ICustomDestinationList`. The trait keeps the COM calls out of the tests.
pub trait Sink {
    /// Start a list: how many items Windows shows, and the paths (file items' arguments, unquoted) the user removed.
    fn begin(&mut self) -> Result<(usize, Vec<String>), String>;
    fn commit(&mut self, list: &JumpList) -> Result<(), String>;
}

/// Build from `recent` and write through `sink`.
pub fn refresh_with(sink: &mut dyn Sink, recent: &Recent, labels: &Labels) -> Result<JumpList, String> {
    let (slots, removed) = sink.begin()?;
    let list = build(recent, labels, slots, &removed);
    sink.commit(&list)?;
    Ok(list)
}

/// Rewrite the Jump List from the stored recent list. Runs on a thread of its own (COM, file checks); later calls
/// wait for an earlier one, so the last change always wins. Debug and test runs that keep their data elsewhere
/// leave the shell's Jump List alone. The RAM measurement build (`isolated-data`) does all the work the shipped app
/// does, shell links and all, and then discards the list instead of committing it (`dry`), so what is measured is
/// the shipped start-up and the user's real Jump List is never touched.
pub fn refresh(dir: std::path::PathBuf) {
    let isolated = crate::test_base().is_some();
    let dry = isolated && crate::full_start_when_isolated();
    if isolated && !dry {
        return;
    }
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    std::thread::spawn(move || {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let recent = crate::doc::recent::list(&dir);
        #[cfg(windows)]
        {
            if let Err(e) = win::with_sink(dry, |sink| refresh_with(sink, &recent, &Labels::from_catalogue()).map(|_| ())) {
                eprintln!("markflow: could not update the Jump List: {e}");
            }
        }
        #[cfg(not(windows))]
        let _ = (recent, dry);
    });
}

/// Undo a quoted argument written by `quote_arg` (the paths of items the user removed come back quoted).
pub fn unquote_arg(arg: &str) -> String {
    let s = arg.trim();
    let Some(inner) = s.strip_prefix('"').and_then(|r| r.strip_suffix('"')) else { return s.to_string() };
    let mut out = String::new();
    let mut slashes = 0usize;
    for c in inner.chars() {
        if c == '\\' {
            slashes += 1;
            continue;
        }
        if c == '"' {
            out.push_str(&"\\".repeat(slashes / 2));
            out.push('"');
        } else {
            out.push_str(&"\\".repeat(slashes));
            out.push(c);
        }
        slashes = 0;
    }
    out.push_str(&"\\".repeat(slashes / 2));
    out
}

#[cfg(windows)]
mod win {
    use super::{unquote_arg, JumpList, Link, Sink};
    use windows::core::{Interface, HSTRING, PCWSTR};
    use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
    use windows::Win32::Storage::EnhancedStorage::PKEY_Title;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
    use windows::Win32::UI::Shell::{DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW, ShellLink};

    struct ComSink {
        list: ICustomDestinationList,
        exe: HSTRING,
        /// Build everything, then abort instead of committing (the RAM measurement build).
        dry: bool,
    }

    fn err(e: windows::core::Error) -> String {
        format!("{e}")
    }

    /// Run `f` with a sink on this thread, inside its own COM apartment.
    pub fn with_sink(dry: bool, f: impl FnOnce(&mut dyn Sink) -> Result<(), String>) -> Result<(), String> {
        // SAFETY: this thread was started for this call; the apartment is closed below after every COM object is dropped.
        let init = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        if init.is_err() {
            return Err(format!("{init:?}"));
        }
        let r = (|| {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            // SAFETY: plain COM object creation on an initialised apartment.
            let list: ICustomDestinationList = unsafe { CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER) }.map_err(err)?;
            let mut sink = ComSink { list, exe: HSTRING::from(exe.as_os_str()), dry };
            f(&mut sink)
        })();
        // SAFETY: balances the successful CoInitializeEx above.
        unsafe { CoUninitialize() };
        r
    }

    impl ComSink {
        fn link(&self, l: &Link) -> windows::core::Result<IShellLinkW> {
            // SAFETY: COM calls on objects this thread created; the strings outlive each call.
            unsafe {
                let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                link.SetPath(&self.exe)?;
                link.SetArguments(&HSTRING::from(l.args.as_str()))?;
                link.SetDescription(&HSTRING::from(l.tooltip.as_str()))?;
                link.SetIconLocation(&self.exe, 0)?;
                let props: IPropertyStore = link.cast()?;
                props.SetValue(&PKEY_Title, &PROPVARIANT::from(l.title.as_str()))?;
                props.Commit()?;
                Ok(link)
            }
        }

        fn collection(&self, links: &[Link]) -> windows::core::Result<IObjectArray> {
            // SAFETY: as above.
            unsafe {
                let coll: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
                for l in links {
                    coll.AddObject(&self.link(l)?)?;
                }
                coll.cast()
            }
        }
    }

    impl Sink for ComSink {
        fn begin(&mut self) -> Result<(usize, Vec<String>), String> {
            let mut slots = 0u32;
            // SAFETY: `slots` is valid for the call; the returned array is read and dropped here.
            let removed: IObjectArray = unsafe { self.list.BeginList(&mut slots) }.map_err(err)?;
            let mut paths = Vec::new();
            // SAFETY: indices below GetCount; each object the user removed is one of our shell links.
            unsafe {
                for i in 0..removed.GetCount().unwrap_or(0) {
                    if let Ok(link) = removed.GetAt::<IShellLinkW>(i) {
                        let mut buf = [0u16; 1024];
                        if link.GetArguments(&mut buf).is_ok() {
                            let args = String::from_utf16_lossy(PCWSTR(buf.as_ptr()).as_wide());
                            paths.push(unquote_arg(&args));
                        }
                    }
                }
            }
            Ok((slots as usize, paths))
        }

        fn commit(&mut self, list: &JumpList) -> Result<(), String> {
            let r = (|| -> windows::core::Result<()> {
                // SAFETY: a list begun in `begin`, objects created on this thread.
                unsafe {
                    for c in &list.categories {
                        self.list.AppendCategory(&HSTRING::from(c.name.as_str()), &self.collection(&c.links)?)?;
                    }
                    self.list.AddUserTasks(&self.collection(&list.tasks)?)?;
                    if self.dry {
                        self.list.AbortList()
                    } else {
                        self.list.CommitList()
                    }
                }
            })();
            if r.is_err() {
                // SAFETY: drops the half-built list; the previous one stays.
                let _ = unsafe { self.list.AbortList() };
            }
            r.map_err(err)
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn entry(path: &str, pinned: bool, exists: bool) -> Entry {
        Entry { path: PathBuf::from(path), pinned, last_opened: 0, exists }
    }

    fn labels() -> Labels {
        Labels { new_doc: "New document".into(), open: "Open…".into(), pinned: "Pinned".into(), recent: "Recent".into() }
    }

    #[test]
    fn pinned_then_recent_then_the_two_tasks() {
        let recent = Recent {
            files: vec![entry("C:\\notes\\b.md", true, true), entry("C:\\notes\\a.md", false, true), entry("D:\\x y\\c.md", false, true)],
            folders: vec![entry("C:\\notes", false, true)],
        };
        let list = build(&recent, &labels(), 10, &[]);
        assert_eq!(list.categories.len(), 2);
        assert_eq!(list.categories[0].name, "Pinned");
        assert_eq!(list.categories[0].links, vec![Link { title: "b.md".into(), args: "\"C:\\notes\\b.md\"".into(), tooltip: "C:\\notes\\b.md".into() }]);
        assert_eq!(list.categories[1].name, "Recent");
        let titles: Vec<_> = list.categories[1].links.iter().map(|l| l.title.as_str()).collect();
        assert_eq!(titles, ["a.md", "c.md"]);
        assert_eq!(list.categories[1].links[1].args, "\"D:\\x y\\c.md\"");
        assert_eq!(list.tasks.iter().map(|t| (t.title.as_str(), t.args.as_str())).collect::<Vec<_>>(), [("New document", NEW_FLAG), ("Open…", OPEN_FLAG)]);
    }

    #[test]
    fn missing_files_removed_items_and_the_slot_limit_are_respected() {
        let recent = Recent {
            files: vec![
                entry("C:\\p1.md", true, true),
                entry("C:\\gone.md", true, false),
                entry("C:\\r1.md", false, true),
                entry("C:\\R2.md", false, true),
                entry("C:\\r3.md", false, true),
            ],
            folders: vec![],
        };
        let list = build(&recent, &labels(), 3, &["c:\\r2.md".to_string()]);
        let all: Vec<_> = list.categories.iter().flat_map(|c| c.links.iter().map(|l| l.title.as_str())).collect();
        assert_eq!(all, ["p1.md", "r1.md", "r3.md"]);
    }

    #[test]
    fn empty_categories_are_left_out_but_the_tasks_stay() {
        let list = build(&Recent::default(), &labels(), 10, &[]);
        assert!(list.categories.is_empty());
        assert_eq!(list.tasks.len(), 2);
        let only_recent = build(&Recent { files: vec![entry("C:\\a.md", false, true)], folders: vec![] }, &labels(), 10, &[]);
        assert_eq!(only_recent.categories.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["Recent"]);
    }

    #[test]
    fn a_file_item_launches_with_exactly_its_path_as_argv() {
        for p in ["C:\\a b\\c.md", "C:\\dir\\", "\\\\server\\share\\x.md", "C:\\odd\"name.md", "C:\\trail\\\\"] {
            let q = quote_arg(p);
            assert_eq!(unquote_arg(&q), p, "{q}");
            // What the launched process sees: one argument, the path, which paths_from_args keeps as it is.
            assert_eq!(crate::commands::paths_from_args([unquote_arg(&q)], None), vec![p.to_string()]);
        }
        assert_eq!(quote_arg("C:\\a b\\c.md"), "\"C:\\a b\\c.md\"");
    }

    #[test]
    fn task_flags_are_read_and_never_taken_for_paths() {
        assert_eq!(task_from_args(["--new".to_string()]), Some(Task::New));
        assert_eq!(task_from_args(["C:\\a.md".to_string(), "--open-dialog".to_string()]), Some(Task::Open));
        assert_eq!(task_from_args(["C:\\a.md".to_string()]), None);
        assert!(crate::commands::paths_from_args([NEW_FLAG.to_string(), OPEN_FLAG.to_string()], None).is_empty());
    }

    #[test]
    fn labels_come_from_the_string_catalogue() {
        let l = Labels::from_catalogue();
        assert_eq!(l, Labels::from_json(include_str!("../../../src/lib/i18n/en.json")));
        for s in [&l.new_doc, &l.open, &l.pinned, &l.recent] {
            assert!(!s.starts_with("jumplist."), "missing catalogue key: {s}");
        }
    }

    struct Fake {
        slots: usize,
        removed: Vec<String>,
        committed: Option<JumpList>,
    }
    impl Sink for Fake {
        fn begin(&mut self) -> Result<(usize, Vec<String>), String> {
            Ok((self.slots, self.removed.clone()))
        }
        fn commit(&mut self, list: &JumpList) -> Result<(), String> {
            self.committed = Some(list.clone());
            Ok(())
        }
    }

    #[test]
    fn refresh_asks_the_sink_for_room_and_commits_what_was_built() {
        let mut sink = Fake { slots: 1, removed: vec!["C:\\a.md".into()], committed: None };
        let recent = Recent { files: vec![entry("C:\\a.md", false, true), entry("C:\\b.md", false, true), entry("C:\\c.md", false, true)], folders: vec![] };
        let built = refresh_with(&mut sink, &recent, &labels()).unwrap();
        assert_eq!(sink.committed.as_ref(), Some(&built));
        assert_eq!(built.categories[0].links.iter().map(|l| l.title.as_str()).collect::<Vec<_>>(), ["b.md"]);
    }
}

//! Folder search: literal by default, regex and match case on request, `.gitignore` respected. A newer search
//! cancels the one before it; results stop at `MAX_MATCHES`.
use super::confine::{inside, simplify};
use super::index::{is_document, walker};
use super::{Workspace, WsError};
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::atomic::Ordering;

pub const MAX_MATCHES: usize = 1_000;
/// Longer files are skipped (they are not notes).
const MAX_FILE: u64 = 10 * 1024 * 1024;
/// How much of a long line a result shows.
const CONTEXT: usize = 80;

#[derive(Debug, Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Opts {
    pub regex: bool,
    pub match_case: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Match {
    pub path: String,
    /// 1-based.
    pub line: usize,
    /// The line, shortened around the match.
    pub text: String,
    /// Where the match sits in `text`, in UTF-16 units (what the front end indexes by).
    pub start: usize,
    pub end: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchOut {
    pub matches: Vec<Match>,
    /// The cap was reached: more matches exist.
    pub truncated: bool,
    /// A newer search took over; `matches` is partial and should be dropped.
    pub cancelled: bool,
}

fn window(line: &str, s: usize, e: usize) -> (String, usize, usize) {
    // Work in chars so a cut never lands inside a character.
    let chars: Vec<(usize, char)> = line.char_indices().collect();
    let cs = chars.iter().position(|(b, _)| *b >= s).unwrap_or(chars.len());
    let ce = chars.iter().position(|(b, _)| *b >= e).unwrap_or(chars.len());
    let from = cs.saturating_sub(CONTEXT);
    let to = (ce + CONTEXT).min(chars.len());
    let text: String = chars[from..to].iter().map(|(_, c)| *c).collect();
    let u16 = |a: usize, b: usize| chars[a..b].iter().map(|(_, c)| c.len_utf16()).sum::<usize>();
    let lead = u16(from, cs);
    (text, lead, lead + u16(cs, ce))
}

/// Search `root`. `cancelled` is asked between files and every few lines.
pub fn search(root: &Path, query: &str, opts: Opts, cap: usize, cancelled: &dyn Fn() -> bool) -> Result<SearchOut, WsError> {
    let mut out = SearchOut { matches: Vec::new(), truncated: false, cancelled: false };
    if query.is_empty() {
        return Ok(out);
    }
    let pattern = if opts.regex { query.to_string() } else { regex::escape(query) };
    let re = RegexBuilder::new(&pattern)
        .case_insensitive(!opts.match_case)
        .size_limit(2 * 1024 * 1024)
        .build()
        .map_err(|e| WsError::BadPattern(e.to_string().lines().last().unwrap_or("Invalid pattern").trim().to_string()))?;
    let r = root.to_path_buf();
    let walk = walker(root).filter_entry(move |e| !e.file_type().is_some_and(|t| t.is_dir()) || e.depth() == 0 || e.path().canonicalize().is_ok_and(|c| inside(&r, &c))).build();
    for item in walk.flatten() {
        if cancelled() {
            out.cancelled = true;
            return Ok(out);
        }
        if !item.file_type().is_some_and(|t| t.is_file()) || !is_document(item.path()) {
            continue;
        }
        if item.metadata().map(|m| m.len() > MAX_FILE).unwrap_or(true) {
            continue;
        }
        let Ok(bytes) = std::fs::read(item.path()) else { continue };
        let Ok(text) = std::str::from_utf8(&bytes) else { continue };
        let text = text.strip_prefix('\u{feff}').unwrap_or(text);
        let shown = simplify(item.path()).to_string_lossy().into_owned();
        for (i, line) in text.lines().enumerate() {
            if i % 512 == 511 && cancelled() {
                out.cancelled = true;
                return Ok(out);
            }
            for m in re.find_iter(line) {
                if m.is_empty() {
                    continue;
                }
                if out.matches.len() >= cap {
                    out.truncated = true;
                    return Ok(out);
                }
                let (t, s, e) = window(line, m.start(), m.end());
                out.matches.push(Match { path: shown.clone(), line: i + 1, text: t, start: s, end: e });
            }
        }
    }
    Ok(out)
}

#[tauri::command]
pub async fn workspace_search(query: String, opts: Opts, ws: tauri::State<'_, Workspace>) -> Result<SearchOut, WsError> {
    let root = ws.root()?;
    // A new search takes the next id; any older one sees it has been replaced and stops.
    let id = ws.search_gen.fetch_add(1, Ordering::SeqCst) + 1;
    let gen = ws.search_gen.clone();
    tauri::async_runtime::spawn_blocking(move || search(&root, &query, opts, MAX_MATCHES, &|| gen.load(Ordering::SeqCst) != id))
    .await
    .map_err(|e| WsError::Io(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::confine::canonical_root;

    fn folder() -> (tempfile::TempDir, std::path::PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let r = canonical_root(d.path()).unwrap();
        std::fs::create_dir_all(r.join("ignored")).unwrap();
        std::fs::write(r.join(".gitignore"), "ignored/\nsecret.md\n").unwrap();
        std::fs::write(r.join("a.md"), "Hello world\nnothing\nhello again\n").unwrap();
        std::fs::write(r.join("ignored/x.md"), "hello hidden\n").unwrap();
        std::fs::write(r.join("secret.md"), "hello secret\n").unwrap();
        std::fs::write(r.join("b.txt"), "a.b and axb\n").unwrap();
        std::fs::write(r.join("bin.md"), [0xff, 0xfe, 0x00, b'h']).unwrap();
        (d, r)
    }
    const NEVER: &dyn Fn() -> bool = &|| false;

    #[test]
    fn finds_literal_text_ignoring_case_by_default_with_lines_and_columns() {
        let (_d, r) = folder();
        let out = search(&r, "hello", Opts::default(), 100, NEVER).unwrap();
        let got: Vec<_> = out.matches.iter().map(|m| (m.line, m.start, m.end)).collect();
        assert_eq!(got, vec![(1, 0, 5), (3, 0, 5)]);
        assert!(out.matches.iter().all(|m| m.path.ends_with("a.md")));
    }

    #[test]
    fn respects_gitignore_without_a_git_repository() {
        let (_d, r) = folder();
        let out = search(&r, "hello", Opts::default(), 100, NEVER).unwrap();
        assert!(!out.matches.iter().any(|m| m.path.contains("ignored") || m.path.ends_with("secret.md")));
    }

    #[test]
    fn match_case_and_literal_dots() {
        let (_d, r) = folder();
        let cs = Opts { match_case: true, ..Default::default() };
        assert_eq!(search(&r, "hello", cs, 100, NEVER).unwrap().matches.len(), 1);
        assert_eq!(search(&r, "a.b", Opts::default(), 100, NEVER).unwrap().matches.len(), 1);
        let rx = Opts { regex: true, ..Default::default() };
        assert_eq!(search(&r, "a.b", rx, 100, NEVER).unwrap().matches.len(), 2);
    }

    #[test]
    fn a_bad_regex_is_reported_not_run() {
        let (_d, r) = folder();
        let rx = Opts { regex: true, ..Default::default() };
        assert!(matches!(search(&r, "(", rx, 100, NEVER), Err(WsError::BadPattern(_))));
        assert!(search(&r, "", rx, 100, NEVER).unwrap().matches.is_empty());
    }

    #[test]
    fn results_stop_at_the_cap_and_say_so() {
        let (_d, r) = folder();
        std::fs::write(r.join("many.md"), "x\n".repeat(50)).unwrap();
        let out = search(&r, "x", Opts::default(), 10, NEVER).unwrap();
        assert_eq!(out.matches.len(), 10);
        assert!(out.truncated);
        assert!(!search(&r, "x", Opts::default(), 1000, NEVER).unwrap().truncated);
    }

    #[test]
    fn a_newer_search_cancels_the_running_one() {
        let (_d, r) = folder();
        let out = search(&r, "hello", Opts::default(), 100, &|| true).unwrap();
        assert!(out.cancelled);
        assert!(out.matches.is_empty());
    }

    #[test]
    fn long_lines_are_cut_around_the_match_in_utf16_units() {
        let (_d, r) = folder();
        let line = format!("{}needle😀{}", "é".repeat(200), "z".repeat(200));
        std::fs::write(r.join("long.md"), &line).unwrap();
        let out = search(&r, "needle", Opts::default(), 100, NEVER).unwrap();
        let m = out.matches.iter().find(|m| m.path.ends_with("long.md")).unwrap();
        let units: Vec<u16> = m.text.encode_utf16().collect();
        assert_eq!(String::from_utf16(&units[m.start..m.end]).unwrap(), "needle");
        assert!(m.text.chars().count() <= 6 + 2 * CONTEXT + 1);
    }
}

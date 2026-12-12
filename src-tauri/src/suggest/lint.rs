//! Markdown hygiene: heading jumps and repeats, images without alt text, broken links and anchors, unclosed fences,
//! bare URLs and mixed list markers (A7). The trailing-space and non-portable-syntax rules stay in the editor's own
//! hygiene source; nothing here repeats them.
//!
//! The checks that need only the block and the outline are `pure` (and cached). The ones that look at the disk are
//! `files`: they run on every request, because a file can appear or go without the block changing.
use super::links::{classify, encode_name, parse_links, percent_decode, reference_dest, Link, Target};
use super::scan::{blank, code_masked, fence_of, lines, Kind};
use super::{BlockText, DiagKind, Hit, HitFix, OutlineItem};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

pub const HEADING_JUMP: &str = "hygiene.heading-jump";
pub const DUPLICATE_HEADING: &str = "hygiene.duplicate-heading";
pub const MISSING_ALT: &str = "hygiene.missing-alt";
pub const BROKEN_LINK: &str = "hygiene.broken-link";
pub const BROKEN_ANCHOR: &str = "hygiene.broken-anchor";
pub const UNCLOSED_FENCE: &str = "hygiene.unclosed-fence";
pub const BARE_URL: &str = "hygiene.bare-url";
pub const MIXED_MARKERS: &str = "hygiene.mixed-list-markers";

/// Links in a block are not looked at past this many.
const LINKS_CAP: usize = 200;
/// Another document is not read for its headings past this size.
const ANCHOR_FILE_MAX: u64 = 2 * 1024 * 1024;

fn hit(from: usize, to: usize, rule: &'static str, params: Vec<(&'static str, String)>, fixes: Vec<HitFix>) -> Hit {
    Hit { from, to, kind: DiagKind::Hygiene, rule, params, fixes }
}

fn normal(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

// ---- Headings ---------------------------------------------------------------------------------------------

/// The words of a heading and where its marker is: `(content, marker)` as byte ranges.
fn heading_parts(text: &str, kind: Kind) -> Option<((usize, usize), Option<(usize, usize)>)> {
    if kind == Kind::SetextHeading {
        let line_end = text.find('\n').unwrap_or(text.len());
        let line = &text[..line_end];
        let start = line.len() - line.trim_start().len();
        let end = line.trim_end().len();
        return (end > start).then_some(((start, end), None));
    }
    let line_end = text.find('\n').unwrap_or(text.len());
    let line = &text[..line_end];
    let start = line.len() - line.trim_start_matches(' ').len();
    let hashes = line[start..].bytes().take_while(|&b| b == b'#').count();
    if hashes == 0 || hashes > 6 {
        return None;
    }
    let mut from = start + hashes;
    from += line[from..].len() - line[from..].trim_start().len();
    let mut to = line.trim_end().len();
    // A closing run of `#` after a space is not part of the words.
    let body = &line[from.min(to)..to];
    let stripped = body.trim_end_matches('#');
    if stripped.len() != body.len() && (stripped.is_empty() || stripped.ends_with([' ', '\t'])) {
        to = from + stripped.trim_end().len();
    }
    (to > from).then_some(((from, to), Some((start, start + hashes))))
}

fn heading_hits(block: &BlockText, kind: Kind, outline: &[OutlineItem], out: &mut Vec<Hit>) {
    let Some(i) = outline.iter().position(|h| h.block == block.id) else { return };
    let Some((content, marker)) = heading_parts(&block.text, kind) else { return };
    let me = &outline[i];
    if i > 0 && me.level > outline[i - 1].level + 1 {
        let want = outline[i - 1].level + 1;
        let fixes = marker
            .map(|(f, t)| vec![HitFix { key: "suggest.fix.headingLevel", params: vec![("level", want.to_string())], safe: false, changes: vec![(f, t, "#".repeat(want as usize))] }])
            .unwrap_or_default();
        out.push(hit(content.0, content.1, HEADING_JUMP, vec![("level", me.level.to_string()), ("previous", outline[i - 1].level.to_string()), ("want", want.to_string())], fixes));
    }
    let mine = normal(&me.text);
    if !mine.is_empty() && outline[..i].iter().any(|h| normal(&h.text) == mine) {
        out.push(hit(content.0, content.1, DUPLICATE_HEADING, vec![("text", me.text.clone())], Vec::new()));
    }
}

// ---- Fences -----------------------------------------------------------------------------------------------

fn fence_hits(text: &str, out: &mut Vec<Hit>) {
    let ls = lines(text);
    let Some(&(s, e)) = ls.first() else { return };
    let Some((c, n, indent)) = fence_of(&text[s..e]) else { return };
    let closed = ls.len() > 1 && {
        let (ls_, le) = *ls.last().expect("two lines at least");
        let last = text[ls_..le].trim();
        last.len() >= n && last.bytes().all(|b| b == c)
    };
    if closed {
        return;
    }
    let fence = (c as char).to_string().repeat(n);
    let fix = HitFix { key: "suggest.fix.closeFence", params: Vec::new(), safe: false, changes: vec![(text.len(), text.len(), format!("\n{fence}"))] };
    out.push(hit(s + indent, e, UNCLOSED_FENCE, vec![("fence", fence)], vec![fix]));
}

// ---- Lists ------------------------------------------------------------------------------------------------

fn marker_hits(text: &str, out: &mut Vec<Hit>) {
    static THEMATIC: OnceLock<regex::Regex> = OnceLock::new();
    let thematic = THEMATIC.get_or_init(|| regex::Regex::new(r"^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$").expect("a fixed pattern"));
    let masked = code_masked(text, Kind::List);
    let masked = String::from_utf8_lossy(&masked);
    // Per nesting level: the indent of its items and the marker its first item used.
    let mut stack: Vec<(usize, u8)> = Vec::new();
    for (s, e) in lines(&masked) {
        let line = &masked[s..e];
        let indent = line.chars().take_while(|c| *c == ' ' || *c == '\t').map(|c| if c == '\t' { 4 } else { 1 }).sum::<usize>();
        let trimmed = line.trim_start();
        let b = trimmed.as_bytes();
        let is_item = b.len() > 1 && matches!(b[0], b'-' | b'*' | b'+') && (b[1] == b' ' || b[1] == b'\t') && !trimmed[1..].trim().is_empty();
        if !is_item || thematic.is_match(line) {
            continue;
        }
        while stack.last().is_some_and(|&(i, _)| indent + 1 < i) {
            stack.pop();
        }
        match stack.last() {
            Some(&(i, _)) if indent < i + 2 => {}
            _ => stack.push((indent, b[0])),
        }
        let expected = stack.last().expect("pushed").1;
        if b[0] != expected {
            let at = s + (line.len() - trimmed.len());
            out.push(hit(at, at + 1, MIXED_MARKERS, vec![("marker", (b[0] as char).to_string()), ("expected", (expected as char).to_string())], Vec::new()));
        }
    }
}

// ---- Links, images and bare URLs --------------------------------------------------------------------------

/// The links of a block: inline ones, and the address of a reference definition.
fn block_links(text: &str, kind: Kind, masked: &[u8]) -> Vec<Link> {
    if kind == Kind::Reference {
        return reference_dest(text)
            .map(|(dest, wrapped)| vec![Link { image: false, open: 0, text: (0, 0), dest, wrapped, end: dest.1 }])
            .unwrap_or_default();
    }
    let mut links = parse_links(masked);
    links.truncate(LINKS_CAP);
    links
}

fn bare_url_hits(kind: Kind, masked: &[u8], links: &[Link], out: &mut Vec<Hit>) {
    static URL: OnceLock<regex::Regex> = OnceLock::new();
    static TAG: OnceLock<regex::Regex> = OnceLock::new();
    if kind == Kind::Reference {
        return;
    }
    let mut b = masked.to_vec();
    for l in links {
        blank(&mut b, if l.image { l.open.saturating_sub(1) } else { l.open }, l.end);
    }
    let s0 = String::from_utf8_lossy(&b).into_owned();
    for m in TAG.get_or_init(|| regex::Regex::new(r"<!--[\s\S]*?-->|</?[A-Za-z][^<>\n]*>").expect("a fixed pattern")).find_iter(&s0) {
        blank(&mut b, m.start(), m.end());
    }
    let s = String::from_utf8_lossy(&b).into_owned();
    for m in URL.get_or_init(|| regex::Regex::new(r"(?i)\b(?:https?|ftp)://[^\s<>]+|\bwww\.[^\s<>]+").expect("a fixed pattern")).find_iter(&s) {
        let mut end = m.end();
        loop {
            let piece = &s[m.start()..end];
            let Some(last) = piece.chars().next_back() else { break };
            let unbalanced = last == ')' && piece.matches(')').count() > piece.matches('(').count();
            if matches!(last, '.' | ',' | ';' | ':' | '!' | '?' | '\'' | '"' | '*' | '_') || unbalanced {
                end -= last.len_utf8();
            } else {
                break;
            }
        }
        if end - m.start() < 8 {
            continue;
        }
        let fix = HitFix { key: "suggest.fix.wrapUrl", params: Vec::new(), safe: false, changes: vec![(m.start(), m.start(), "<".into()), (end, end, ">".into())] };
        out.push(hit(m.start(), end, BARE_URL, Vec::new(), vec![fix]));
    }
}

/// What does not depend on the disk.
pub fn pure(block: &BlockText, kind: Kind, outline: &[OutlineItem], anchors: &[String], complete: bool) -> Vec<Hit> {
    let mut out = Vec::new();
    let text = block.text.as_str();
    // Without the whole outline a jump, a repeat or an anchor cannot be judged.
    if kind.is_heading() && complete {
        heading_hits(block, kind, outline, &mut out);
    }
    if kind == Kind::FencedCode {
        fence_hits(text, &mut out);
        return out;
    }
    if kind.is_code() {
        return out;
    }
    let masked = code_masked(text, kind);
    let links = block_links(text, kind, &masked);
    for l in &links {
        if l.image && text[l.text.0..l.text.1].trim().is_empty() {
            out.push(hit(l.open - 1, l.text.1 + 1, MISSING_ALT, Vec::new(), Vec::new()));
        }
        if let Target::Anchor(frag) = classify(&text[l.dest.0..l.dest.1]) {
            if complete && !has_anchor(outline, anchors, &frag) {
                out.push(hit(l.dest.0, l.dest.1, BROKEN_ANCHOR, vec![("anchor", frag)], Vec::new()));
            }
        }
    }
    bare_url_hits(kind, &masked, &links, &mut out);
    if kind == Kind::List {
        marker_hits(text, &mut out);
    }
    out
}

fn has_anchor(outline: &[OutlineItem], anchors: &[String], frag: &str) -> bool {
    let f = frag.to_lowercase();
    f == "top" || outline.iter().any(|h| h.slug.to_lowercase() == f) || anchors.iter().any(|a| a.to_lowercase() == f)
}

// ---- Files ------------------------------------------------------------------------------------------------

/// Where a block's links are resolved: the document, the folder it may read other documents' headings from, and the outline.
pub struct FileEnv<'a> {
    pub doc: Option<&'a Path>,
    pub root: Option<&'a Path>,
    pub outline: &'a [OutlineItem],
    pub anchors: &'a [String],
    pub complete: bool,
}

/// A path on a disk of this machine (not a network share or a mapped drive). Nothing else is ever touched.
pub fn is_local(path: &Path) -> bool {
    let full = path.to_string_lossy();
    // `\\?\C:\x` is the same drive as `C:\x`; `\\?\UNC\` is a share.
    let s = full.strip_prefix(r"\\?\").filter(|rest| !rest.starts_with("UNC\\")).unwrap_or(&full);
    if s.starts_with(r"\\") || s.starts_with("//") {
        return false;
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        let b = s.as_bytes();
        if b.len() >= 2 && b[1] == b':' && b[0].is_ascii_alphabetic() {
            let root: Vec<u16> = std::ffi::OsStr::new(&format!("{}:\\", b[0] as char)).encode_wide().chain(Some(0)).collect();
            // SAFETY: `root` is a NUL-terminated wide string that outlives the call.
            let t = unsafe { windows_sys::Win32::Storage::FileSystem::GetDriveTypeW(root.as_ptr()) };
            // DRIVE_REMOVABLE, DRIVE_FIXED, DRIVE_RAMDISK
            return matches!(t, 2 | 3 | 6);
        }
        return false;
    }
    #[cfg(not(windows))]
    {
        true
    }
}

fn distance(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut cur = vec![i + 1];
        for (j, cb) in b.iter().enumerate() {
            cur.push((prev[j] + usize::from(ca != cb)).min(prev[j + 1] + 1).min(cur[j] + 1));
        }
        prev = cur;
    }
    prev[b.len()]
}

/// The name in `dir` that is closest to `wanted` (compared without case), if one is close enough to be a typo.
pub fn closest_name(dir: &Path, wanted: &str) -> Option<String> {
    let rd = std::fs::read_dir(dir).ok()?;
    let w = wanted.to_lowercase();
    let limit = (w.chars().count() / 3).max(2);
    let mut best: Option<(usize, String)> = None;
    for e in rd.flatten().take(2000) {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') && !wanted.starts_with('.') {
            continue;
        }
        let d = distance(&name.to_lowercase(), &w);
        if d <= limit && best.as_ref().is_none_or(|(bd, bn)| d < *bd || (d == *bd && name < *bn)) {
            best = Some((d, name));
        }
    }
    best.map(|(_, n)| n)
}

fn slugs_of(path: &Path) -> Option<Vec<String>> {
    if std::fs::metadata(path).ok()?.len() > ANCHOR_FILE_MAX {
        return None;
    }
    let doc = crate::doc::io::open(path).ok()?;
    let mut all: Vec<String> = crate::workspace::index::headings_of(&doc.text).into_iter().map(|h| h.slug.to_lowercase()).collect();
    all.extend(super::scan::extra_anchors(&doc.text).into_iter().map(|a| a.to_lowercase()));
    Some(all)
}

/// Another document's headings may be read only inside the opened folder or below the folder of this document.
fn may_read(target: &Path, doc_folder: &Path, root: Option<&Path>) -> Option<PathBuf> {
    let c = crate::workspace::confine::simplify(&target.canonicalize().ok()?);
    let folder = crate::workspace::confine::simplify(&doc_folder.canonicalize().ok()?);
    let inside_root = root.is_some_and(|r| crate::workspace::confine::inside(r, &c));
    (inside_root || crate::workspace::confine::inside(&folder, &c)).then_some(c)
}

/// Relative links and images whose file is missing, and anchors in other documents that do not exist. Metadata only,
/// on local disks; UNC paths and web links are never looked at, and an untitled document has nothing to resolve against.
pub fn files(block: &BlockText, kind: Kind, env: &FileEnv) -> Vec<Hit> {
    let mut out = Vec::new();
    let Some(doc) = env.doc else { return out };
    if kind.is_code() {
        return out;
    }
    let Some(folder) = doc.parent() else { return out };
    let text = block.text.as_str();
    let masked = code_masked(text, kind);
    for l in block_links(text, kind, &masked) {
        let raw = &text[l.dest.0..l.dest.1];
        let Target::File { path, raw_len, frag } = classify(raw) else { continue };
        // `raw_len` counts from the start of `raw`; the name itself starts after the blanks the writer left.
        let lead = raw.len() - raw.trim_start().len();
        let target = folder.join(path.replace('\\', "/"));
        if !is_local(&target) {
            continue;
        }
        match std::fs::metadata(&target) {
            Ok(m) => {
                let Some(frag) = frag else { continue };
                if !m.is_file() || !crate::workspace::index::is_document(&target) {
                    continue;
                }
                let Some(real) = may_read(&target, folder, env.root) else { continue };
                let same_doc = doc.canonicalize().ok().map(|d| crate::workspace::confine::simplify(&d)).is_some_and(|d| d == real);
                let known = if same_doc {
                    // The outline of this document is only known when the editor read all of it.
                    env.complete.then(|| env.outline.iter().map(|h| h.slug.to_lowercase()).chain(env.anchors.iter().map(|a| a.to_lowercase())).collect::<Vec<_>>())
                } else {
                    slugs_of(&real)
                };
                if let Some(slugs) = known {
                    if frag != "top" && !slugs.contains(&frag.to_lowercase()) {
                        let at = l.dest.0 + raw_len;
                        out.push(hit(at, l.dest.1, BROKEN_ANCHOR, vec![("anchor", frag)], Vec::new()));
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let mut fixes = Vec::new();
                let wanted = path.rsplit(['/', '\\']).next().unwrap_or("");
                if let (Some(dir), false) = (target.parent(), wanted.is_empty()) {
                    if dir.is_dir() {
                        if let Some(name) = closest_name(dir, wanted) {
                            let raw_path = &raw[..raw_len];
                            let prefix = &raw_path[..raw_path.rfind(['/', '\\']).map_or(0, |i| i + 1)];
                            let tail = &raw[raw_len..];
                            let written = format!("{prefix}{}{tail}", encode_name(&name));
                            let wrap = !l.wrapped && written.contains([' ', '(', ')']);
                            let (from, to, insert) = if wrap { (l.dest.0, l.dest.1, format!("<{written}>")) } else { (l.dest.0, l.dest.1, written) };
                            fixes.push(HitFix { key: "suggest.fix.linkTo", params: vec![("name", name)], safe: false, changes: vec![(from, to, insert)] });
                        }
                    }
                }
                out.push(hit(l.dest.0 + lead, l.dest.0 + raw_len, BROKEN_LINK, vec![("target", percent_decode(raw[lead..raw_len].trim_end()))], fixes));
            }
            Err(_) => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn a_verbatim_drive_path_is_local_and_a_verbatim_unc_path_is_not() {
        assert!(is_local(Path::new(r"\\?\C:\Windows")));
        assert!(is_local(Path::new(r"C:\Windows")));
        assert!(!is_local(Path::new(r"\\?\UNC\server\share\a.md")));
        assert!(!is_local(Path::new(r"\\server\share\a.md")));
    }
}

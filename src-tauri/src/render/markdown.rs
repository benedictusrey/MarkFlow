//! Markdown to HTML in Rust: comrak (GFM, footnotes, alerts, math) then ammonia (see `sanitize`).
//!
//! `comrak_options` is the single place comrak is configured; export reuses it.
use super::sanitize::sanitize_html;
use comrak::nodes::NodeValue;
use comrak::{parse_document, Anchorizer, Arena, Options};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RenderOpts {
    /// Emit `data-sourcepos` on block elements (scroll sync maps the preview to the editor with it).
    pub sourcepos: bool,
    /// `[[page]]` links (non-portable, off by default).
    pub wiki_links: bool,
    /// `==highlight==` (not CommonMark, but the ribbon writes it, so it is drawn).
    pub highlight: bool,
    /// `^sup^` (non-portable, off by default).
    pub superscript: bool,
    /// `~sub~` (non-portable, off by default).
    pub subscript: bool,
    /// Treat a leading `---` (YAML) or `+++` (TOML) block as front matter.
    pub front_matter: bool,
}

impl Default for RenderOpts {
    fn default() -> Self {
        Self { sourcepos: true, wiki_links: false, highlight: true, superscript: false, subscript: false, front_matter: true }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Heading {
    pub level: u8,
    pub text: String,
    pub slug: String,
    /// 1-based line of the heading in the source.
    pub line: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FrontMatter {
    /// `"yaml"` or `"toml"`.
    pub kind: String,
    /// Top-level `key: value` / `key = value` pairs; empty when the block is nested or unparseable.
    pub entries: Vec<(String, String)>,
    pub raw: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderOut {
    pub html: String,
    pub headings: Vec<Heading>,
    pub has_math: bool,
    pub has_mermaid: bool,
    pub front_matter: Option<FrontMatter>,
}

/// The one comrak configuration. Sanitising is ammonia's job, so raw HTML is rendered (`unsafe`) and the
/// tag filter stays off.
pub fn comrak_options(opts: &RenderOpts) -> Options<'static> {
    let mut o = Options::default();
    o.extension.table = true;
    o.extension.strikethrough = true;
    o.extension.autolink = true;
    o.extension.tasklist = true;
    o.extension.tagfilter = false;
    o.extension.footnotes = true;
    o.extension.alerts = true;
    o.extension.math_dollars = true;
    o.extension.shortcodes = true;
    o.extension.header_ids = Some(String::new());
    o.extension.superscript = opts.superscript;
    o.extension.subscript = opts.subscript;
    o.extension.highlight = opts.highlight;
    o.extension.wikilinks_title_after_pipe = opts.wiki_links;
    // Front matter is split off before comrak sees the text (see `split_front_matter`).
    o.render.r#unsafe = true;
    o.render.sourcepos = opts.sourcepos;
    o.render.tasklist_classes = true;
    o
}

/// Cut a leading `---` YAML or `+++` TOML block from `text`. The block is replaced by as many newlines
/// as it spanned so every later line keeps its number.
pub fn split_front_matter(text: &str) -> (Option<FrontMatter>, String) {
    let (kind, fence) = if text.starts_with("---") {
        ("yaml", "---")
    } else if text.starts_with("+++") {
        ("toml", "+++")
    } else {
        return (None, text.to_owned());
    };
    let mut lines = text.split_inclusive('\n');
    let first = lines.next().unwrap_or("");
    if first.trim_end() != fence {
        return (None, text.to_owned());
    }
    let mut raw = String::new();
    let mut consumed = first.len();
    let mut newlines = first.matches('\n').count();
    for line in lines {
        consumed += line.len();
        newlines += line.matches('\n').count();
        let t = line.trim_end();
        if t == fence || (kind == "yaml" && t == "...") {
            let raw = raw.trim_end_matches(['\r', '\n']).to_owned();
            let entries = parse_entries(kind, &raw).unwrap_or_default();
            let mut body = "\n".repeat(newlines);
            body.push_str(&text[consumed..]);
            return (Some(FrontMatter { kind: kind.to_owned(), entries, raw }), body);
        }
        raw.push_str(line);
    }
    (None, text.to_owned())
}

fn parse_entries(kind: &str, raw: &str) -> Option<Vec<(String, String)>> {
    let sep = if kind == "yaml" { ':' } else { '=' };
    let mut out = Vec::new();
    for line in raw.lines() {
        let t = line.trim_end();
        if t.trim().is_empty() || t.trim_start().starts_with('#') {
            continue;
        }
        // Indented lines, list items and TOML tables mean nesting: show the raw block instead.
        if t.starts_with([' ', '\t', '[', '-']) {
            return None;
        }
        let (key, value) = t.split_once(sep)?;
        let key = key.trim();
        if key.is_empty() || key.contains(' ') && !key.starts_with(['"', '\'']) {
            return None;
        }
        let value = value.trim();
        // A block scalar or an unclosed array/object continues on the next lines.
        if matches!(value, "|" | ">" | "|-" | ">-" | "|+" | ">+") || value.is_empty() && kind == "yaml" {
            return None;
        }
        if value.starts_with(['[', '{']) && !(value.ends_with(']') || value.ends_with('}')) {
            return None;
        }
        out.push((unquote(key).to_owned(), unquote(value).to_owned()));
    }
    Some(out)
}

fn unquote(s: &str) -> &str {
    let b = s.as_bytes();
    if b.len() >= 2 && (b[0] == b'"' || b[0] == b'\'') && b[b.len() - 1] == b[0] {
        &s[1..s.len() - 1]
    } else {
        s
    }
}

fn plain_text<'a>(node: &'a comrak::nodes::AstNode<'a>, out: &mut String) {
    for d in node.descendants() {
        match &d.data.borrow().value {
            NodeValue::Text(t) => out.push_str(t),
            NodeValue::Code(c) => out.push_str(&c.literal),
            NodeValue::Math(m) => out.push_str(&m.literal),
            NodeValue::SoftBreak | NodeValue::LineBreak => out.push(' '),
            _ => {}
        }
    }
}

/// The text of `node` without its marks (an image's alt text, a heading's words).
pub fn plain_text_of<'a>(node: &'a comrak::nodes::AstNode<'a>, out: &mut String) {
    plain_text(node, out);
}

/// Most block quotes and list levels one line may open. Deeper markers are escaped, so they show as text.
const MAX_NESTING: usize = 100;
/// Indentation kept in front of a container marker; the rest is dropped.
const MAX_INDENT: usize = 200;

/// Length of the container marker at `b[i..]` and the offset inside it where an escape goes.
fn marker_at(b: &[u8], i: usize) -> Option<(usize, usize)> {
    let blank = |j: usize| j >= b.len() || b[j] == b' ' || b[j] == b'\t' || b[j] == b'\r' || b[j] == b'\n';
    match *b.get(i)? {
        b'>' => Some((1, 0)),
        b'-' | b'*' | b'+' if blank(i + 1) => Some((1, 0)),
        b'0'..=b'9' => {
            let digits = b[i..].iter().take_while(|c| c.is_ascii_digit()).count();
            (digits <= 9 && matches!(b.get(i + digits), Some(b'.' | b')')) && blank(i + digits + 1)).then_some((digits + 1, digits))
        }
        _ => None,
    }
}

fn cap_line(line: &str) -> Option<String> {
    let b = line.as_bytes();
    let (mut i, mut depth, mut done) = (0, 0, 0);
    let mut out = String::new();
    let mut changed = false;
    loop {
        let ws = i;
        while i < b.len() && (b[i] == b' ' || b[i] == b'\t') {
            i += 1;
        }
        let Some((len, esc)) = marker_at(b, i) else { break };
        if i - ws > MAX_INDENT {
            out.push_str(&line[done..ws + MAX_INDENT]);
            done = i;
            changed = true;
        }
        depth += 1;
        if depth > MAX_NESTING {
            out.push_str(&line[done..i + esc]);
            out.push('\\');
            done = i + esc;
            changed = true;
            break;
        }
        i += len;
    }
    changed.then(|| {
        out.push_str(&line[done..]);
        out
    })
}

/// Bound how deep one line can nest containers. Pathological input (100 000 `>` in a row) otherwise
/// costs minutes of parsing; with `panic = "abort"` a stack overflow would end the session.
/// Newlines are untouched, so source lines stay true.
pub fn limit_nesting(text: &str) -> std::borrow::Cow<'_, str> {
    let mut out: Option<String> = None;
    let mut copied = 0;
    let mut pos = 0;
    for line in text.split_inclusive('\n') {
        if let Some(fixed) = cap_line(line) {
            let o = out.get_or_insert_with(|| String::with_capacity(text.len()));
            o.push_str(&text[copied..pos]);
            o.push_str(&fixed);
            copied = pos + line.len();
        }
        pos += line.len();
    }
    match out {
        Some(mut o) => {
            o.push_str(&text[copied..]);
            o.into()
        }
        None => text.into(),
    }
}

/// Element depth past which raw HTML is not passed on: deeply nested markup makes the sanitiser's parser crawl.
const MAX_HTML_DEPTH: usize = 600;

/// Deepest element nesting in `html`, counted from its tags (an upper-bound estimate, linear time).
fn html_depth(html: &str) -> usize {
    const VOID: [&str; 14] = ["br", "hr", "img", "input", "meta", "link", "area", "base", "col", "embed", "source", "track", "wbr", "param"];
    let b = html.as_bytes();
    let (mut depth, mut max, mut i, mut next_gt) = (0usize, 0usize, 0usize, 0usize);
    while let Some(off) = b[i..].iter().position(|&c| c == b'<') {
        i += off + 1;
        match b.get(i) {
            Some(b'/') => depth = depth.saturating_sub(1),
            Some(c) if c.is_ascii_alphabetic() => {
                let end = b[i..].iter().position(|&c| !c.is_ascii_alphanumeric()).map_or(b.len(), |n| i + n);
                let name = html[i..end].to_ascii_lowercase();
                // The next '>' is remembered, so the scan for it never covers the same bytes twice.
                if next_gt < end {
                    next_gt = b[end..].iter().position(|&c| c == b'>').map_or(b.len(), |n| end + n);
                }
                let close = next_gt;
                if !VOID.contains(&name.as_str()) && b.get(close.wrapping_sub(1)) != Some(&b'/') {
                    depth += 1;
                    max = max.max(depth);
                }
            }
            _ => {}
        }
    }
    max
}

/// Render `text` to sanitised HTML and collect the outline, in one pass over the document.
pub fn render(text: &str, opts: &RenderOpts) -> RenderOut {
    let (front_matter, body) = if opts.front_matter { split_front_matter(text) } else { (None, text.to_owned()) };
    let mut options = comrak_options(opts);
    let arena = Arena::new();
    let body = limit_nesting(&body);
    let root = parse_document(&arena, &body, &options);

    let mut headings = Vec::new();
    let (mut has_math, mut has_mermaid) = (false, false);
    let mut anchors = Anchorizer::new();
    for node in root.descendants() {
        // An alert without a title of its own gets the catalogue's word for its kind (comrak's default is English).
        if let NodeValue::Alert(a) = &mut node.data.borrow_mut().value {
            if a.title.is_none() {
                a.title = Some(crate::i18n::alert_title(a.alert_type));
            }
        }
        let data = node.data.borrow();
        match &data.value {
            NodeValue::Heading(h) => {
                let mut text = String::new();
                plain_text(node, &mut text);
                let slug = anchors.anchorize(&text);
                headings.push(Heading { level: h.level, text, slug, line: data.sourcepos.start.line });
            }
            NodeValue::Math(_) => has_math = true,
            NodeValue::CodeBlock(c) => {
                let lang = c.info.split_whitespace().next().unwrap_or("");
                if lang.eq_ignore_ascii_case("mermaid") {
                    has_mermaid = true;
                } else if lang.eq_ignore_ascii_case("math") {
                    has_math = true;
                }
            }
            _ => {}
        }
    }

    let mut raw = String::with_capacity(body.len() * 2);
    // Writing to a String cannot fail.
    let _ = comrak::format_html(root, &options, &mut raw);
    if html_depth(&raw) > MAX_HTML_DEPTH {
        // Raw HTML this deep is an attack or an accident; keep the Markdown and leave the HTML out.
        options.render.r#unsafe = false;
        raw.clear();
        let _ = comrak::format_html(root, &options, &mut raw);
    }
    let html = sanitize_html(&raw);
    RenderOut { html, headings, has_math, has_mermaid, front_matter }
}

/// Render the document off the main thread: large documents take tens of milliseconds.
#[tauri::command]
pub async fn render_markdown(text: String, opts: Option<RenderOpts>) -> Result<RenderOut, String> {
    let opts = opts.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || render(&text, &opts)).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(text: &str) -> RenderOut {
        render(text, &RenderOpts::default())
    }

    #[test]
    fn script_and_onerror_are_stripped() {
        let out = r("hi\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n");
        assert!(!out.html.contains("script") && !out.html.contains("onerror"), "{}", out.html);
        assert!(out.html.contains("hi"));
        let out = r("[x](javascript:alert(1)) and [y](JaVaScRiPt:alert(1))");
        assert!(!out.html.to_lowercase().contains("javascript"), "{}", out.html);
    }

    #[test]
    fn duplicate_heading_slugs_match_github() {
        let out = r("# Intro\n\n## Intro\n\n### Intro\n\n# Hello, World!\n\n## `code` & *em*\n");
        let slugs: Vec<_> = out.headings.iter().map(|h| h.slug.as_str()).collect();
        assert_eq!(slugs, ["intro", "intro-1", "intro-2", "hello-world", "code--em"]);
        assert_eq!(out.headings[0], Heading { level: 1, text: "Intro".into(), slug: "intro".into(), line: 1 });
        assert_eq!(out.headings[1].level, 2);
        assert_eq!(out.headings[1].line, 3);
        assert_eq!(out.headings[4].text, "code & em");
        assert!(out.html.contains("id=\"user-content-intro\"") && out.html.contains("id=\"user-content-intro-1\"") && out.html.contains("id=\"user-content-intro-2\""), "{}", out.html);
    }

    #[test]
    fn heading_lines_ignore_front_matter_block() {
        let out = r("---\ntitle: T\n---\n\n# After\n");
        assert_eq!(out.headings[0].line, 5);
    }

    /// The page without the source positions (they differ when only trailing spaces differ).
    fn page(text: &str) -> String {
        let html = r(text).html;
        let mut out = String::new();
        let mut rest = html.as_str();
        while let Some(at) = rest.find(" data-sourcepos=\"") {
            out.push_str(&rest[..at]);
            let tail = &rest[at + " data-sourcepos=\"".len()..];
            rest = &tail[tail.find('"').map_or(0, |q| q + 1)..];
        }
        out.push_str(rest);
        out
    }

    /// The same table as src/lib/suggest/trailing-cases.json drives in hygiene.test.ts: whenever the suggestion rule
    /// flags trailing whitespace, the page is identical without it; whenever the page would change, the rule leaves
    /// the whitespace alone. A fix that is "safe" must never change the render.
    #[test]
    fn flagged_trailing_whitespace_never_changes_the_page() {
        let cases: Vec<serde_json::Value> = serde_json::from_str(include_str!("../../../src/lib/suggest/trailing-cases.json")).unwrap();
        assert!(cases.len() > 30);
        for c in cases {
            let name = c["name"].as_str().unwrap();
            let (text, stripped) = (c["text"].as_str().unwrap(), c["stripped"].as_str().unwrap());
            let same = page(text) == page(stripped);
            if c["flag"].as_bool().unwrap() {
                assert!(same, "flagged, but the page changes: {name}\n{}\n{}", page(text), page(stripped));
            }
            // The editor holds LF (it normalises CRLF on load), so the rule and the preview see LF text. A file that
            // still reaches the renderer with CRLF must come out the same way.
            if c["flag"].as_bool().unwrap() {
                let crlf = |t: &str| t.replace('\n', "\r\n");
                assert_eq!(page(&crlf(text)), page(&crlf(stripped)), "flagged, but the page changes with CRLF: {name}");
            }
            if c["differs"].as_bool().unwrap_or(false) {
                assert!(!same, "listed as changing the page, but it does not: {name}");
                assert!(!c["flag"].as_bool().unwrap(), "flagged, but the page changes: {name}");
            }
        }
    }

    #[test]
    fn trailing_spaces_are_a_hard_break_only_before_more_of_the_paragraph() {
        // The suggestion pipeline (src/lib/suggest/hygiene.ts) leaves two or more spaces before a paragraph
        // continuation alone and removes trailing whitespace everywhere else. The preview must agree.
        for spaces in ["  ", "   ", "     "] {
            let kept = page(&format!("one{spaces}\ntwo\n"));
            assert!(kept.contains("<br"), "{} spaces: {kept}", spaces.len());
            assert_ne!(kept, page("one\ntwo\n"), "removing a hard break changes the page");
        }
        assert_eq!(page("para   \n\n# head  \n\n- item  \n- next\n\nlast   "), page("para\n\n# head\n\n- item\n- next\n\nlast"));
        assert_eq!(page("one \ntwo\n"), page("one\ntwo\n"), "a single trailing space is not a break");
    }

    #[test]
    fn front_matter_yaml() {
        let out = r("---\ntitle: \"Hello\"\ntags: [a, b]\ndraft: true\n# comment\n---\nBody\n");
        let fm = out.front_matter.unwrap();
        assert_eq!(fm.kind, "yaml");
        assert_eq!(fm.entries, vec![("title".into(), "Hello".into()), ("tags".into(), "[a, b]".into()), ("draft".into(), "true".into())]);
        assert!(fm.raw.starts_with("title:"));
        assert!(out.html.contains("Body") && !out.html.contains("Hello"), "{}", out.html);
    }

    #[test]
    fn front_matter_toml() {
        let out = r("+++\ntitle = \"Post\"\ncount = 3\n+++\n\n# H\n");
        let fm = out.front_matter.unwrap();
        assert_eq!(fm.kind, "toml");
        assert_eq!(fm.entries, vec![("title".into(), "Post".into()), ("count".into(), "3".into())]);
        assert_eq!(out.headings[0].line, 6);
    }

    #[test]
    fn front_matter_nested_keeps_raw_only() {
        let out = r("---\nauthor:\n  name: Ann\n  mail: a@b.c\ntags:\n  - x\n---\nText\n");
        let fm = out.front_matter.unwrap();
        assert!(fm.entries.is_empty());
        assert!(fm.raw.contains("name: Ann"));
        let out = r("+++\n[table]\nkey = 1\n+++\nText\n");
        assert!(out.front_matter.unwrap().entries.is_empty());
    }

    #[test]
    fn not_front_matter() {
        // No closing fence, or not at the very top: an ordinary thematic break.
        assert!(r("---\ntitle: x\n").front_matter.is_none());
        let out = r("Intro\n\n---\n\nmore\n");
        assert!(out.front_matter.is_none() && out.html.contains("<hr"));
        let out = render("---\na: b\n---\nx", &RenderOpts { front_matter: false, ..RenderOpts::default() });
        assert!(out.front_matter.is_none());
    }

    #[test]
    fn alerts_keep_classes() {
        let out = r("> [!NOTE]\n> Useful.\n\n> [!WARNING]\n> Careful.\n");
        assert!(out.html.contains("markdown-alert markdown-alert-note"), "{}", out.html);
        assert!(out.html.contains("markdown-alert-warning") && out.html.contains("markdown-alert-title"), "{}", out.html);
        // The default titles are the catalogue's words; a title the document gives is kept.
        assert!(out.html.contains(&format!(">{}</p>", crate::i18n::t("alert.warning"))), "{}", out.html);
        let own = r("> [!TIP] Mine\n> x\n");
        assert!(own.html.contains(">Mine</p>"), "{}", own.html);
    }

    #[test]
    fn math_is_marked() {
        let out = r("Inline $a^2$ and\n\n$$\nx = y\n$$\n");
        assert!(out.has_math && !out.has_mermaid);
        assert!(out.html.contains("data-math-style=\"inline\""), "{}", out.html);
        assert!(out.html.contains("data-math-style=\"display\""), "{}", out.html);
        assert!(!r("Price is $5 and costs\n").has_math);
    }

    #[test]
    fn mermaid_fence_is_detected() {
        let out = r("```mermaid\ngraph TD; A-->B\n```\n");
        assert!(out.has_mermaid && !out.has_math);
        assert!(out.html.contains("language-mermaid"), "{}", out.html);
        assert!(!r("```js\nlet a = 1;\n```\n").has_mermaid);
    }

    #[test]
    fn gfm_features_render() {
        let out = r("| a | b |\n|:-:|--|\n| 1 | 2 |\n\n- [x] done\n- [ ] todo\n\n~~gone~~ https://example.com\n\nNote[^1]\n\n[^1]: The note.\n\n:smile:\n");
        assert!(out.html.contains("<table") && out.html.contains("align=\"center\""), "{}", out.html);
        assert!(out.html.contains("type=\"checkbox\"") && out.html.contains("checked"), "{}", out.html);
        assert!(out.html.contains(">gone</del>") && out.html.contains("href=\"https://example.com\""), "{}", out.html);
        assert!(out.html.contains("class=\"footnotes\"") && out.html.contains("class=\"footnote-ref\"") && out.html.contains("The note."), "{}", out.html);
        assert!(out.html.contains('\u{1F604}'), "{}", out.html);
    }

    #[test]
    fn sourcepos_is_kept_and_optional() {
        assert!(r("# A\n\ntext\n").html.contains("data-sourcepos=\"3:1-3:4\""));
        assert!(!render("text", &RenderOpts { sourcepos: false, ..RenderOpts::default() }).html.contains("sourcepos"));
    }

    #[test]
    fn non_portable_extensions_are_opt_in() {
        let on = RenderOpts { superscript: true, subscript: true, wiki_links: true, ..RenderOpts::default() };
        let text = "==hi== x^2^ H~2~O [[Page]]";
        let off = render(text, &RenderOpts::default()).html;
        assert!(off.contains(">hi</mark>"), "the ribbon's Highlight writes this: {off}");
        assert!(!off.contains("<sup>") && !off.contains("<sub>") && !off.contains("wikilink"), "{off}");
        let h = render(text, &on).html;
        assert!(h.contains(">hi</mark>") && h.contains(">2</sup>") && h.contains(">2</sub>"), "{h}");
        assert!(h.contains("href=\"Page\""), "{h}");
    }

    #[test]
    fn relative_links_and_images_survive() {
        let h = r("[doc](other.md#x) ![pic](img/a.png \"T\")").html;
        assert!(h.contains("href=\"other.md#x\"") && h.contains("src=\"img/a.png\"") && h.contains("title=\"T\""), "{h}");
    }

    #[test]
    fn render_times() {
        let unit = "# Heading {i}\n\nSome *emphasis*, **strong** text with `code` and a [link](https://example.com).\n\n- one\n- two\n\n```rust\nfn main() {}\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n";
        let build = |bytes: usize| (0..bytes / unit.len()).map(|i| unit.replace("{i}", &i.to_string())).collect::<String>();
        let (kb100, mb1) = (build(100 * 1024), build(1024 * 1024));
        let t = std::time::Instant::now();
        let a = r(&kb100);
        let d100 = t.elapsed();
        let t = std::time::Instant::now();
        let b = r(&mb1);
        let d1m = t.elapsed();
        eprintln!("render 100 KB: {d100:?} ({} headings); 1 MB: {d1m:?} ({} headings); debug_assertions={}", a.headings.len(), b.headings.len(), cfg!(debug_assertions));
        assert!(!a.html.is_empty() && !b.html.is_empty());
        if d100.as_millis() > 150 {
            eprintln!("WARNING: 100 KB render exceeded the 150 ms budget (expected in unoptimised builds)");
        }
    }

    /// Render on a thread with the stack size of a Tokio blocking thread (2 MiB).
    fn render_small_stack(text: String) -> RenderOut {
        std::thread::Builder::new().stack_size(2 * 1024 * 1024).spawn(move || render(&text, &RenderOpts::default())).unwrap().join().unwrap()
    }

    #[test]
    fn pathological_nesting_does_not_crash() {
        let n = 100_000;
        let cases: Vec<(&str, String)> = vec![
            ("blockquotes", ">".repeat(n)),
            ("spaced blockquotes", "> ".repeat(n)),
            ("divs", "<div>".repeat(n)),
            ("list items", (0..50_000).map(|i| format!("{}- x\n", " ".repeat(i.min(2000)))).collect()),
            ("nested bullets", "- ".repeat(50_000)),
            ("brackets", "[".repeat(n)),
            ("emphasis", "*a ".repeat(n)),
            ("link parens", "[a](".repeat(n / 4)),
            ("unclosed tags", "<div ".repeat(n)),
            ("open angles", "<".repeat(2 * n)),
        ];
        for (name, text) in cases {
            eprintln!("start {name}");
            let t = std::time::Instant::now();
            let out = render_small_stack(text);
            eprintln!("{name}: ok in {:?}, {} bytes", t.elapsed(), out.html.len());
        }
    }

    #[test]
    fn ids_get_the_user_content_prefix() {
        let out = r("# Intro\n\n[go](#intro)\n\n<a id=\"app\"></a>\n\nNote[^1]\n\n[^1]: n\n");
        assert!(out.html.contains("id=\"user-content-intro\""), "{}", out.html);
        assert!(out.html.contains("href=\"#user-content-intro\""), "{}", out.html);
        assert!(out.html.contains("id=\"user-content-app\""), "{}", out.html);
        assert!(out.html.contains("href=\"#user-content-fn-1\"") && out.html.contains("id=\"user-content-fn-1\""), "{}", out.html);
        assert_eq!(out.headings[0].slug, "intro");
    }

    #[test]
    fn nesting_limit_only_touches_extreme_lines() {
        let normal = "> quote\n> > deeper\n\n- a\n  - b\n    1. c\n\n1) x\n";
        assert!(matches!(limit_nesting(normal), std::borrow::Cow::Borrowed(_)));
        let deep = format!("{}x\nnext\n", "> ".repeat(150));
        let capped = limit_nesting(&deep);
        assert_eq!(capped.matches('\n').count(), 2);
        assert_eq!(capped.matches('\\').count(), 1);
        assert!(capped.starts_with(&"> ".repeat(100)));
        assert!(capped.contains("\\>") && capped.ends_with("next\n"));
        let wide = format!("{}- x\n", " ".repeat(5000));
        assert!(limit_nesting(&wide).len() < 300);
    }

    #[test]
    fn very_deep_raw_html_is_left_out_but_the_text_stays() {
        let out = r(&format!("hello\n\n{}", "<div>".repeat(700)));
        assert!(out.html.contains("hello") && !out.html.contains("<div"), "{}", out.html.len());
        let ok = r(&format!("{}text{}", "<div>".repeat(50), "</div>".repeat(50)));
        assert!(ok.html.contains("text") && ok.html.contains("<div"));
    }
}

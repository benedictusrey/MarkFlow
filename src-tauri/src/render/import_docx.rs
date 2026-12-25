//! Open a Word document: its text becomes Markdown. The body is read into plain HTML, which `html_to_md` converts.
//! Headings, bold, italic, strikethrough, sub and superscript, links, lists, quotes, tables and footnotes are kept;
//! pictures, comments and deleted (tracked) text are left out. `docx-rs` is not used to read: it panics on input it
//! does not expect, and a release build ends on a panic.
use crate::grants::Grants;
use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;
use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};

/// No Word file larger than this is opened, and no part of one unpacks to more.
const MAX_BYTES: u64 = 64 * 1024 * 1024;
/// Footnote marks travel through the HTML converter as private characters, so it does not escape them.
const NOTE_OPEN: char = '\u{E000}';
const NOTE_CLOSE: char = '\u{E001}';

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    pub text: String,
    /// Pictures that were left out.
    pub pictures: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error, Serialize)]
#[serde(tag = "kind", content = "message")]
pub enum ImportError {
    #[error("MarkFlow has not been given access to that file.")]
    PathNotGranted,
    #[error("The file could not be read: {0}")]
    Io(String),
    #[error("The file is larger than 64 MB.")]
    TooLarge,
    #[error("This is not a Word document (.docx).")]
    NotWord,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct Fmt {
    bold: bool,
    italic: bool,
    strike: bool,
    sup: bool,
    sub: bool,
}

#[derive(Debug, Clone, PartialEq)]
struct Piece {
    fmt: Fmt,
    link: Option<String>,
    text: String,
}

#[derive(Default)]
struct Para {
    pieces: Vec<Piece>,
    style: String,
    outline: Option<u8>,
    list: Option<(String, u8)>,
}

#[derive(Default)]
struct Parts {
    /// Style id to heading level (1 to 6), and the ids of quote styles.
    headings: HashMap<String, u8>,
    quotes: Vec<String>,
    /// Lists of a style: style id to (numbering id, level).
    style_lists: HashMap<String, (String, u8)>,
    /// (numbering id, level) that count; every other list has bullets.
    ordered: HashMap<(String, u8), bool>,
    links: HashMap<String, String>,
}

fn attr(e: &BytesStart, name: &str) -> Option<String> {
    e.attributes().flatten().find(|a| a.key.local_name().as_ref() == name.as_bytes()).map(|a| {
        let raw = String::from_utf8_lossy(&a.value).into_owned();
        quick_xml::escape::unescape(&raw).map(|c| c.into_owned()).unwrap_or(raw)
    })
}

/// `<w:b/>` is on; `<w:b w:val="0"/>` is off.
fn on(e: &BytesStart) -> bool {
    !matches!(attr(e, "val").as_deref(), Some("0" | "false" | "off" | "none"))
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Walk an XML part: `f` gets every start (or empty) tag, end tag and text. A malformed rest ends the walk.
enum Node<'a> {
    Open(&'a BytesStart<'a>),
    Close(&'a [u8]),
    Text(String),
}
fn walk(xml: &str, mut f: impl FnMut(Node)) {
    let mut r = Reader::from_str(xml);
    loop {
        match r.read_event() {
            Ok(Event::Start(e)) => f(Node::Open(&e)),
            Ok(Event::Empty(e)) => {
                f(Node::Open(&e));
                f(Node::Close(e.local_name().as_ref()));
            }
            Ok(Event::End(e)) => f(Node::Close(e.local_name().as_ref())),
            Ok(Event::Text(t)) => f(Node::Text(String::from_utf8_lossy(&t).into_owned())),
            Ok(Event::CData(t)) => f(Node::Text(String::from_utf8_lossy(&t).into_owned())),
            Ok(Event::GeneralRef(t)) => {
                let raw = format!("&{};", String::from_utf8_lossy(&t));
                f(Node::Text(quick_xml::escape::unescape(&raw).map(|c| c.into_owned()).unwrap_or_default()));
            }
            Ok(Event::Eof) | Err(_) => break,
            Ok(_) => {}
        }
    }
}

fn read_styles(xml: &str, p: &mut Parts) {
    let (mut id, mut name, mut outline, mut num, mut lvl) = (String::new(), String::new(), None::<u8>, None::<String>, 0u8);
    walk(xml, |n| match n {
        Node::Open(e) => match e.local_name().as_ref() {
            b"style" => {
                id = attr(e, "styleId").unwrap_or_default();
                (name, outline, num, lvl) = (String::new(), None, None, 0);
            }
            b"name" => name = attr(e, "val").unwrap_or_default().to_lowercase(),
            b"outlineLvl" => outline = attr(e, "val").and_then(|v| v.parse().ok()),
            b"numId" => num = attr(e, "val"),
            b"ilvl" => lvl = attr(e, "val").and_then(|v| v.parse().ok()).unwrap_or(0),
            _ => {}
        },
        Node::Close(b"style") => {
            let by_name = name.strip_prefix("heading ").and_then(|v| v.parse::<u8>().ok());
            let level = if name == "title" { Some(1) } else { by_name.or(outline.map(|o| o.saturating_add(1))) };
            if let Some(l) = level.filter(|l| (1..=6).contains(l)) {
                p.headings.insert(id.clone(), l);
            } else if name.contains("quote") {
                p.quotes.push(id.clone());
            } else if let Some(n) = num.take() {
                p.style_lists.insert(id.clone(), (n, lvl));
            }
        }
        _ => {}
    });
}

fn read_numbering(xml: &str, p: &mut Parts) {
    let mut formats: HashMap<(String, u8), bool> = HashMap::new();
    let (mut abs, mut lvl, mut num) = (String::new(), 0u8, None::<String>);
    let mut uses: Vec<(String, String)> = Vec::new();
    walk(xml, |n| {
        let Node::Open(e) = n else { return };
        match e.local_name().as_ref() {
            b"abstractNum" => (abs, num) = (attr(e, "abstractNumId").unwrap_or_default(), None),
            b"lvl" => lvl = attr(e, "ilvl").and_then(|v| v.parse().ok()).unwrap_or(0),
            b"numFmt" if num.is_none() => {
                formats.insert((abs.clone(), lvl), !matches!(attr(e, "val").as_deref(), Some("bullet" | "none") | None));
            }
            b"num" => num = attr(e, "numId"),
            b"abstractNumId" => {
                if let (Some(n), Some(a)) = (&num, attr(e, "val")) {
                    uses.push((n.clone(), a));
                }
            }
            _ => {}
        }
    });
    for (n, a) in uses {
        for l in 0..9 {
            if let Some(o) = formats.get(&(a.clone(), l)) {
                p.ordered.insert((n.clone(), l), *o);
            }
        }
    }
}

fn read_links(xml: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    walk(xml, |n| {
        if let Node::Open(e) = n {
            if attr(e, "Type").is_some_and(|t| t.ends_with("/hyperlink")) {
                if let (Some(id), Some(t)) = (attr(e, "Id"), attr(e, "Target")) {
                    out.insert(id, t);
                }
            }
        }
    });
    out
}

/// The inline HTML of a paragraph. Runs that look alike are joined, and spaces stay outside the marks, so the Markdown
/// marks close where they should.
fn inline(pieces: &[Piece], plain_bold: bool) -> String {
    let mut joined: Vec<Piece> = Vec::new();
    for p in pieces {
        let mut p = p.clone();
        p.fmt.bold &= !plain_bold;
        match joined.last_mut() {
            Some(l) if l.fmt == p.fmt && l.link == p.link => l.text.push_str(&p.text),
            _ => joined.push(p),
        }
    }
    let mut out = String::new();
    for p in joined {
        let core = p.text.trim();
        if core.is_empty() {
            out.push_str(&escape(&p.text).replace('\n', "<br>"));
            continue;
        }
        let start = p.text.len() - p.text.trim_start().len();
        let (lead, trail) = (&p.text[..start], &p.text[start + core.len()..]);
        let mut h = escape(core).replace('\n', "<br>");
        for (yes, tag) in [(p.fmt.sup, "sup"), (p.fmt.sub, "sub"), (p.fmt.strike, "del"), (p.fmt.italic, "em"), (p.fmt.bold, "strong")] {
            if yes {
                h = format!("<{tag}>{h}</{tag}>");
            }
        }
        if let Some(l) = &p.link {
            h = format!("<a href=\"{}\">{h}</a>", escape(l));
        }
        out.push_str(&lead.replace('\n', "<br>"));
        out.push_str(&h);
        out.push_str(&trail.replace('\n', "<br>"));
    }
    out
}

/// The body of `document.xml` (or `footnotes.xml`, one string per note) as HTML.
struct Body<'a> {
    parts: &'a Parts,
    out: String,
    /// The lists open now, outermost first: whether each one counts.
    lists: Vec<bool>,
    pictures: usize,
    notes: Vec<(String, String)>,
}

impl Body<'_> {
    fn close_lists(&mut self, to: usize) {
        while self.lists.len() > to {
            let ordered = self.lists.pop().unwrap_or(false);
            self.out.push_str(if ordered { "</li></ol>" } else { "</li></ul>" });
        }
    }

    fn paragraph(&mut self, p: Para) {
        let heading = self.parts.headings.get(&p.style).copied().or(p.outline.map(|o| o.saturating_add(1)).filter(|l| *l <= 6));
        let html = inline(&p.pieces, heading.is_some());
        if html.trim().is_empty() {
            return;
        }
        // A numbering id of 0 takes a paragraph out of the list of its style.
        let list = p.list.or_else(|| self.parts.style_lists.get(&p.style).cloned()).filter(|(n, _)| n != "0");
        if let (None, Some((num, level))) = (heading, list) {
            let depth = usize::from(level.min(8)) + 1;
            let ordered = self.parts.ordered.get(&(num, level)).copied().unwrap_or(false);
            self.close_lists(depth);
            if self.lists.len() == depth && self.lists.last() != Some(&ordered) {
                self.close_lists(depth - 1);
            }
            if self.lists.len() == depth {
                self.out.push_str("</li><li>");
            }
            while self.lists.len() < depth {
                self.lists.push(ordered);
                self.out.push_str(if ordered { "<ol><li>" } else { "<ul><li>" });
            }
            self.out.push_str(&html);
            return;
        }
        self.close_lists(0);
        match heading {
            Some(l) => self.out.push_str(&format!("<h{l}>{html}</h{l}>")),
            None if self.parts.quotes.contains(&p.style) => self.out.push_str(&format!("<blockquote><p>{html}</p></blockquote>")),
            None => self.out.push_str(&format!("<p>{html}</p>")),
        }
    }

    fn read(&mut self, xml: &str) {
        let (mut para, mut fmt, mut link) = (Para::default(), Fmt::default(), None::<String>);
        let (mut in_text, mut in_run, mut skip) = (false, false, 0usize);
        // Tables: only the outermost one is a table; what is in a table inside a cell is that cell's text.
        let (mut depth, mut rows, mut cell) = (0usize, Vec::<Vec<String>>::new(), String::new());
        let mut note: Option<String> = None;
        walk(xml, |n| match n {
            Node::Open(e) => {
                let name = e.local_name();
                let name = name.as_ref();
                // Moved and deleted text, and the fallback copy of a drawing.
                if skip > 0 || matches!(name, b"del" | b"moveFrom" | b"Fallback") {
                    skip += 1;
                    return;
                }
                let mut push = |text: &str| para.pieces.push(Piece { fmt, link: link.clone(), text: text.into() });
                match name {
                    b"p" => (para, fmt) = (Para::default(), Fmt::default()),
                    b"r" => (in_run, fmt) = (true, Fmt::default()),
                    b"t" => in_text = true,
                    b"tab" if in_run => push(" "),
                    b"br" | b"cr" if in_run => {
                        if attr(e, "type").as_deref() != Some("page") {
                            push("\n");
                        }
                    }
                    b"noBreakHyphen" => push("-"),
                    b"b" if in_run => fmt.bold = on(e),
                    b"i" if in_run => fmt.italic = on(e),
                    b"strike" | b"dstrike" if in_run => fmt.strike = on(e),
                    b"vertAlign" if in_run => {
                        let v = attr(e, "val").unwrap_or_default();
                        (fmt.sup, fmt.sub) = (v == "superscript", v == "subscript");
                    }
                    b"pStyle" => para.style = attr(e, "val").unwrap_or_default(),
                    b"outlineLvl" => para.outline = attr(e, "val").and_then(|v| v.parse().ok()),
                    b"ilvl" => para.list.get_or_insert_with(Default::default).1 = attr(e, "val").and_then(|v| v.parse().ok()).unwrap_or(0),
                    b"numId" => para.list.get_or_insert_with(Default::default).0 = attr(e, "val").unwrap_or_default(),
                    b"hyperlink" => link = attr(e, "id").and_then(|id| self.parts.links.get(&id).cloned()),
                    b"footnoteReference" => {
                        if let Some(id) = attr(e, "id") {
                            fmt = Fmt::default();
                            para.pieces.push(Piece { fmt, link: None, text: format!("{NOTE_OPEN}{id}{NOTE_CLOSE}") });
                        }
                    }
                    b"blip" | b"imagedata" => self.pictures += 1,
                    b"tbl" => {
                        depth += 1;
                        if depth == 1 {
                            self.close_lists(0);
                            rows.clear();
                        }
                    }
                    b"tr" if depth == 1 => rows.push(Vec::new()),
                    b"tc" if depth == 1 => cell.clear(),
                    b"footnote" => note = attr(e, "id").filter(|_| attr(e, "type").is_none()),
                    _ => {}
                }
            }
            Node::Close(name) => {
                if skip > 0 {
                    skip -= 1;
                    return;
                }
                match name {
                    b"t" => in_text = false,
                    b"r" => in_run = false,
                    b"hyperlink" => link = None,
                    b"p" => {
                        let p = std::mem::take(&mut para);
                        if depth > 0 {
                            // The first row becomes the header, which is bold as it is.
                            let html = inline(&p.pieces, rows.len() == 1);
                            if !html.trim().is_empty() {
                                if !cell.is_empty() {
                                    cell.push_str("<br>");
                                }
                                cell.push_str(&html);
                            }
                        } else {
                            self.paragraph(p);
                        }
                    }
                    b"tc" if depth == 1 => {
                        if let Some(r) = rows.last_mut() {
                            r.push(std::mem::take(&mut cell));
                        }
                    }
                    b"tbl" => {
                        depth = depth.saturating_sub(1);
                        if depth == 0 {
                            self.out.push_str("<table>");
                            for (i, r) in rows.drain(..).enumerate() {
                                let tag = if i == 0 { "th" } else { "td" };
                                self.out.push_str("<tr>");
                                r.iter().for_each(|c| self.out.push_str(&format!("<{tag}>{c}</{tag}>")));
                                self.out.push_str("</tr>");
                            }
                            self.out.push_str("</table>");
                        }
                    }
                    b"footnote" => {
                        self.close_lists(0);
                        let html = std::mem::take(&mut self.out);
                        if let Some(id) = note.take() {
                            self.notes.push((id, html));
                        }
                    }
                    _ => {}
                }
            }
            Node::Text(t) => {
                if in_text && skip == 0 {
                    para.pieces.push(Piece { fmt, link: link.clone(), text: t });
                }
            }
        });
        self.close_lists(0);
    }
}

/// Convert the bytes of a `.docx` file.
pub fn convert(bytes: &[u8]) -> Result<Imported, ImportError> {
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|_| ImportError::NotWord)?;
    let mut part = |name: &str| -> Result<Option<String>, ImportError> {
        let Ok(f) = zip.by_name(name) else { return Ok(None) };
        let mut buf = Vec::new();
        f.take(MAX_BYTES + 1).read_to_end(&mut buf).map_err(|e| ImportError::Io(e.to_string()))?;
        if buf.len() as u64 > MAX_BYTES {
            return Err(ImportError::TooLarge);
        }
        Ok(Some(String::from_utf8_lossy(&buf).into_owned()))
    };
    let document = part("word/document.xml")?.ok_or(ImportError::NotWord)?;
    let mut parts = Parts::default();
    if let Some(x) = part("word/styles.xml")? {
        read_styles(&x, &mut parts);
    }
    if let Some(x) = part("word/numbering.xml")? {
        read_numbering(&x, &mut parts);
    }
    if let Some(x) = part("word/_rels/document.xml.rels")? {
        parts.links = read_links(&x);
    }
    let mut body = Body { parts: &parts, out: String::new(), lists: Vec::new(), pictures: 0, notes: Vec::new() };
    body.read(&document);
    let (html, pictures) = (std::mem::take(&mut body.out), body.pictures);
    if let Some(x) = part("word/footnotes.xml")? {
        body.read(&x);
    }
    let md = |html: &str| super::html_to_md::convert(html);
    let mut text = md(&html);
    for (id, html) in &body.notes {
        let mark = format!("{NOTE_OPEN}{id}{NOTE_CLOSE}");
        if text.contains(&mark) {
            text.push_str(&format!("\n\n{mark}: {}", md(html).replace('\n', "\n    ")));
        }
    }
    // An ampersand between words needs no backslash.
    let mut text = text.replace("\\& ", "& ").replace(NOTE_OPEN, "[^").replace(NOTE_CLOSE, "]");
    if !text.is_empty() {
        text.push('\n');
    }
    Ok(Imported { text, pictures })
}

fn open(path: &Path) -> Result<Imported, ImportError> {
    let io = |e: std::io::Error| ImportError::Io(e.to_string());
    if std::fs::metadata(path).map_err(io)?.len() > MAX_BYTES {
        return Err(ImportError::TooLarge);
    }
    convert(&std::fs::read(path).map_err(io)?)
}

/// The text of a Word document as Markdown. The file itself is only read.
#[tauri::command]
pub async fn docx_open(path: PathBuf, grants: tauri::State<'_, Grants>) -> Result<Imported, ImportError> {
    let path = grants.check(&path).map_err(|_| ImportError::PathNotGranted)?;
    tauri::async_runtime::spawn_blocking(move || open(&path)).await.map_err(|e| ImportError::Io(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn docx(files: &[(&str, &str)]) -> Vec<u8> {
        let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        for (name, text) in files {
            z.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(text.as_bytes()).unwrap();
        }
        z.finish().unwrap().into_inner()
    }
    fn body(xml: &str) -> String {
        convert(&docx(&[("word/document.xml", &format!("<w:document><w:body>{xml}</w:body></w:document>"))])).unwrap().text
    }
    const STYLES: &str = r#"<w:styles><w:style w:styleId="Kop1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="Q"><w:name w:val="Intense Quote"/></w:style></w:styles>"#;
    const NUMBERING: &str = r#"<w:numbering><w:abstractNum w:abstractNumId="7"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="3"><w:abstractNumId w:val="7"/></w:num></w:numbering>"#;

    #[test]
    fn marks_close_where_the_words_end_and_split_runs_are_joined() {
        let md = body(r#"<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bo</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">ld </w:t></w:r><w:r><w:t>a &amp; b &lt;c&gt;</w:t></w:r><w:r><w:rPr><w:b w:val="0"/><w:i/></w:rPr><w:t>x</w:t></w:r></w:p>"#);
        assert!(md.starts_with("**Bold** a & b \\<c>"), "{md}");
        assert!(md.trim_end().ends_with("*x*") || md.trim_end().ends_with("_x_"), "{md}");
    }

    #[test]
    fn headings_follow_the_style_name_in_any_language_and_lists_nest() {
        let item = |lvl: u8, t: &str| format!(r#"<w:p><w:pPr><w:numPr><w:ilvl w:val="{lvl}"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t>{t}</w:t></w:r></w:p>"#);
        let doc = format!(
            r#"<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Kop1"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Title</w:t></w:r></w:p>{}{}{}<w:p><w:pPr><w:pStyle w:val="Q"/></w:pPr><w:r><w:t>said</w:t></w:r></w:p></w:body></w:document>"#,
            item(0, "one"), item(1, "inner"), item(0, "two")
        );
        let md = convert(&docx(&[("word/document.xml", &doc), ("word/styles.xml", STYLES), ("word/numbering.xml", NUMBERING)])).unwrap().text;
        assert!(md.starts_with("# Title\n"), "{md}");
        let at = |s: &str| md.lines().find(|l| l.contains(s)).unwrap_or_else(|| panic!("{s} in {md}")).to_string();
        assert!(at("one").starts_with("1."), "{md}");
        assert!(at("inner").starts_with("  ") && at("inner").trim_start().starts_with(['-', '*']), "{md}");
        assert!(at("two").starts_with("2."), "{md}");
        assert_eq!(at("said"), "> said");
    }

    #[test]
    fn tables_links_and_footnotes_are_kept_deleted_text_and_pictures_are_not() {
        let doc = r#"<w:document><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:hyperlink r:id="r1"><w:r><w:t>site</w:t></w:r></w:hyperlink><w:r><w:footnoteReference w:id="2"/></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:moveFrom><w:r><w:t>moved</w:t></w:r></w:moveFrom><w:r><w:drawing><a:blip r:embed="p"/></w:drawing></w:r></w:p></w:body></w:document>"#;
        let rels = r#"<Relationships><Relationship Id="r1" Type="http://x/hyperlink" Target="https://a.example/?a=1&amp;b=2"/></Relationships>"#;
        let notes = r#"<w:footnotes><w:footnote w:type="separator" w:id="0"><w:p/></w:footnote><w:footnote w:id="2"><w:p><w:r><w:t>Source.</w:t></w:r></w:p></w:footnote></w:footnotes>"#;
        let got = convert(&docx(&[("word/document.xml", doc), ("word/_rels/document.xml.rels", rels), ("word/footnotes.xml", notes)])).unwrap();
        let md = &got.text;
        assert!(md.contains("| A") && md.contains("| 1") && md.contains("| - |"), "{md}");
        assert!(md.contains("[site](https://a.example/?a=1\\&b=2)[^2]"), "{md}");
        assert!(md.ends_with("[^2]: Source.\n"), "{md}");
        assert!(!md.contains("gone") && !md.contains("moved"), "{md}");
        assert_eq!(got.pictures, 1);
    }

    #[test]
    fn what_word_export_writes_comes_back() {
        let dir = tempfile::tempdir().unwrap();
        let md = "# Plan\n\nSome **bold** text.\n\n1. one\n2. two\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n";
        let bytes = crate::render::export_docx::build_docx(md, Some(dir.path())).unwrap();
        let back = convert(&bytes).unwrap().text;
        for s in ["# Plan\n", "**bold**", "1.", "2.", "| A", "| 1"] {
            assert!(back.contains(s), "{s:?} in {back}");
        }
    }

    #[test]
    fn a_file_that_is_not_word_or_is_broken_is_an_answer_not_a_crash() {
        assert_eq!(convert(b"plain text"), Err(ImportError::NotWord));
        assert_eq!(convert(&docx(&[("a.txt", "x")])), Err(ImportError::NotWord));
        assert_eq!(body("<w:p><w:r><w:t>kept</w:t></w:r></w:p><w:p <<<"), "kept\n");
        assert_eq!(body(""), "");
    }
}

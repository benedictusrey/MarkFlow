//! Word export: the document's comrak AST written with `docx-rs`. Headings use Word's own Heading 1 to 6 styles, so
//! Word's navigation pane and table of contents know them. Lists are real numbered and bulleted lists (nesting by
//! level), GFM tables are Word tables, code and math are in a monospace style, links are hyperlinks and local images
//! (inside the document's folder, same caps as HTML) are embedded. Front matter is left out, except a `title` when the
//! document has no level 1 heading. Raw HTML is left out.
use super::export_html::{image_mime, local_image, read_capped, ExportResult, MAX_IMAGE, MAX_TOTAL};
use super::markdown::{comrak_options, limit_nesting, split_front_matter, RenderOpts};
use comrak::nodes::{AstNode, ListType, NodeValue, TableAlignment};
use comrak::{parse_document, Arena};
use docx_rs::{
    AbstractNumbering, AlignmentType, BreakType, Docx, Hyperlink, HyperlinkType, IndentLevel, Level, LevelJc, LevelOverride, LevelText, NumberFormat,
    Numbering, NumberingId, Paragraph, Pic, Run, RunFonts, Shading, SpecialIndentType, Start, Style, StyleType, Table, TableCell, TableRow,
};
use std::path::{Path, PathBuf};

const TOKENS_CSS: &str = include_str!("../../../src/styles/tokens.css");

/// Bulleted lists use this numbering; each numbered list gets its own instance of `ORDERED_ABSTRACT`.
const BULLET_NUM: usize = 1;
const BULLET_ABSTRACT: usize = 1;
const ORDERED_ABSTRACT: usize = 2;
/// Word's twentieths of a point per list level.
const LEVEL_INDENT: i32 = 360;
/// The widest an image is shown, in pixels (about the text width of an A4 page).
const MAX_IMAGE_WIDTH: u32 = 600;

/// The first family of a `tokens.css` font token, e.g. `--font-mono` (fonts are named only there).
pub fn token_font(token: &str) -> String {
    let line = TOKENS_CSS.lines().find(|l| l.trim_start().starts_with(&format!("{token}:"))).unwrap_or("");
    let value = line.split_once(':').map_or("", |(_, v)| v);
    value.split(',').next().unwrap_or("").trim().trim_matches(['\'', '"', ';']).to_owned()
}

/// A colour of the clean preset (Dawn) as Word writes it: six hex digits.
fn dawn_hex(group: &str, token: &str) -> String {
    super::export_html::dawn()[group][token].as_str().unwrap_or("#000000").trim_start_matches('#').to_owned()
}

enum Block {
    P(Paragraph),
    T(Table),
}

#[derive(Clone, Copy, Default)]
struct Fmt {
    bold: bool,
    italic: bool,
    strike: bool,
    code: bool,
    sup: bool,
    sub: bool,
    mark: bool,
}

enum Inline {
    Run(Run),
    Link(Hyperlink),
}

struct Ctx {
    dir: Option<PathBuf>,
    total: u64,
    mono: String,
    next_num: usize,
    numberings: Vec<Numbering>,
    out: Vec<Block>,
}

impl Ctx {
    fn run(&self, text: &str, f: Fmt) -> Run {
        let mut r = Run::new().add_text(text);
        if f.bold {
            r = r.bold();
        }
        if f.italic {
            r = r.italic();
        }
        if f.strike {
            r = r.strike();
        }
        if f.mark {
            r = r.highlight("yellow");
        }
        if f.code {
            r = r.style("CodeChar");
        }
        if f.sup {
            r.run_property = r.run_property.vert_align(docx_rs::VertAlignType::SuperScript);
        }
        if f.sub {
            r.run_property = r.run_property.vert_align(docx_rs::VertAlignType::SubScript);
        }
        r
    }

    /// The picture for a local image, or None (then its alt text is written).
    fn picture(&mut self, src: &str) -> Option<Pic> {
        let file = local_image(self.dir.as_deref()?, src)?;
        let bytes = read_capped(&file, MAX_IMAGE)?;
        // Word reads PNG, JPEG and GIF whatever the part is called; docx-rs names every picture `.png`.
        if !matches!(image_mime(&bytes), Some("image/png" | "image/jpeg" | "image/gif")) {
            return None;
        }
        let (w, h) = image_size(&bytes)?;
        if self.total + bytes.len() as u64 > MAX_TOTAL {
            return None;
        }
        self.total += bytes.len() as u64;
        let (w, h) = if w > MAX_IMAGE_WIDTH { (MAX_IMAGE_WIDTH, ((u64::from(h) * u64::from(MAX_IMAGE_WIDTH)) / u64::from(w)).max(1) as u32) } else { (w, h) };
        Some(Pic::new_with_dimensions(bytes, w, h))
    }

    fn inlines<'a>(&mut self, node: &'a AstNode<'a>, f: Fmt, out: &mut Vec<Inline>) {
        for child in node.children() {
            let value = child.data.borrow().value.clone();
            match value {
                NodeValue::Text(t) => out.push(Inline::Run(self.run(&t, f))),
                NodeValue::Code(c) => out.push(Inline::Run(self.run(&c.literal, Fmt { code: true, ..f }))),
                NodeValue::Math(m) => out.push(Inline::Run(self.run(&m.literal, Fmt { code: true, ..f }))),
                NodeValue::SoftBreak => out.push(Inline::Run(self.run(" ", f))),
                NodeValue::LineBreak => out.push(Inline::Run(Run::new().add_break(BreakType::TextWrapping))),
                NodeValue::Emph => self.inlines(child, Fmt { italic: true, ..f }, out),
                NodeValue::Strong => self.inlines(child, Fmt { bold: true, ..f }, out),
                NodeValue::Strikethrough => self.inlines(child, Fmt { strike: true, ..f }, out),
                NodeValue::Highlight => self.inlines(child, Fmt { mark: true, ..f }, out),
                NodeValue::Superscript => self.inlines(child, Fmt { sup: true, ..f }, out),
                NodeValue::Subscript => self.inlines(child, Fmt { sub: true, ..f }, out),
                NodeValue::ShortCode(s) => out.push(Inline::Run(self.run(&s.emoji, f))),
                NodeValue::FootnoteReference(r) => out.push(Inline::Run(self.run(&format!("[{}]", r.name), Fmt { sup: true, ..f }))),
                NodeValue::Link(l) => {
                    let mut inner = Vec::new();
                    self.inlines(child, f, &mut inner);
                    match crate::commands::external_url(&l.url) {
                        Some(url) => {
                            let mut link = Hyperlink::new(url, HyperlinkType::External);
                            for i in inner {
                                if let Inline::Run(r) = i {
                                    link = link.add_run(r.style("Hyperlink"));
                                }
                            }
                            out.push(Inline::Link(link));
                        }
                        None => out.extend(inner),
                    }
                }
                NodeValue::WikiLink(_) => self.inlines(child, f, out),
                NodeValue::Image(l) => match self.picture(&l.url) {
                    Some(pic) => out.push(Inline::Run(Run::new().add_image(pic))),
                    None => {
                        let mut alt = String::new();
                        super::markdown::plain_text_of(child, &mut alt);
                        out.push(Inline::Run(self.run(&alt, Fmt { italic: true, ..f })));
                    }
                },
                // Raw HTML is not carried into Word.
                NodeValue::HtmlInline(_) | NodeValue::Raw(_) => {}
                _ => self.inlines(child, f, out),
            }
        }
    }

    fn paragraph<'a>(&mut self, node: &'a AstNode<'a>, p: Paragraph) -> Paragraph {
        let mut items = Vec::new();
        self.inlines(node, Fmt::default(), &mut items);
        add_inlines(p, items)
    }

    fn code(&self, literal: &str, indent: i32) -> Paragraph {
        let mut run = Run::new();
        let text = literal.strip_suffix('\n').unwrap_or(literal);
        for (i, line) in text.split('\n').enumerate() {
            if i > 0 {
                run = run.add_break(BreakType::TextWrapping);
            }
            run = run.add_text(line.trim_end_matches('\r'));
        }
        with_indent(Paragraph::new().style("Code").add_run(run), indent)
    }

    /// Blocks under `node`. `indent` is the list depth's indentation; `quote` puts paragraphs in the Quote style.
    fn blocks<'a>(&mut self, node: &'a AstNode<'a>, indent: i32, quote: bool) {
        for child in node.children() {
            self.block(child, indent, quote);
        }
    }

    /// One block, wherever it is (the document, a quote, a list item). Nothing is dropped: a block without a richer
    /// mapping becomes a paragraph of its text.
    fn block<'a>(&mut self, child: &'a AstNode<'a>, indent: i32, quote: bool) {
        let value = child.data.borrow().value.clone();
        match value {
            NodeValue::Heading(h) => {
                let p = self.paragraph(child, with_indent(Paragraph::new().style(&format!("Heading{}", h.level.clamp(1, 6))), indent));
                self.out.push(Block::P(p));
            }
            NodeValue::Paragraph => {
                let base = if quote { Paragraph::new().style("Quote") } else { Paragraph::new() };
                let p = self.paragraph(child, with_indent(base, indent));
                self.out.push(Block::P(p));
            }
            NodeValue::CodeBlock(c) => {
                // Mermaid and math fences are their source text, in the code style.
                let p = self.code(&c.literal, indent);
                self.out.push(Block::P(p));
            }
            NodeValue::Math(m) => {
                let p = self.code(&m.literal, indent);
                self.out.push(Block::P(p));
            }
            NodeValue::BlockQuote | NodeValue::MultilineBlockQuote(_) => self.blocks(child, indent + LEVEL_INDENT, true),
            NodeValue::Alert(a) => {
                let title = a.title.clone().unwrap_or_else(|| crate::i18n::alert_title(a.alert_type));
                let p = with_indent(Paragraph::new().style("Quote"), indent + LEVEL_INDENT).add_run(Run::new().add_text(title).bold());
                self.out.push(Block::P(p));
                self.blocks(child, indent + LEVEL_INDENT, true);
            }
            NodeValue::List(l) => self.list(child, l.list_type, l.start, 0, indent),
            NodeValue::Table(t) => {
                let table = self.table(child, &t.alignments);
                self.out.push(Block::T(table));
            }
            NodeValue::ThematicBreak => self.out.push(Block::P(with_indent(Paragraph::new().style("Rule"), indent))),
            NodeValue::FootnoteDefinition(f) => {
                let start = self.out.len();
                self.blocks(child, indent, quote);
                if let Some(Block::P(p)) = self.out.get_mut(start) {
                    let first = std::mem::take(p);
                    let mut label = Paragraph::new().add_run(Run::new().add_text(format!("[{}] ", f.name)));
                    label.property = first.property.clone();
                    label.children.extend(first.children);
                    *p = label;
                }
            }
            // Raw HTML is not carried into Word as markup: its words are (never a script's or a style sheet's).
            NodeValue::HtmlBlock(h) => {
                let text = html_text(&h.literal);
                if !text.is_empty() {
                    self.out.push(Block::P(with_indent(Paragraph::new(), indent).add_run(Run::new().add_text(text))));
                }
            }
            // Front matter was cut off before parsing.
            NodeValue::FrontMatter(_) => {}
            _ => {
                if child.children().any(|c| c.data.borrow().value.block()) {
                    self.blocks(child, indent, quote);
                } else if child.data.borrow().value.contains_inlines() {
                    let p = self.paragraph(child, with_indent(Paragraph::new(), indent));
                    self.out.push(Block::P(p));
                } else {
                    let mut text = String::new();
                    super::markdown::plain_text_of(child, &mut text);
                    if !text.trim().is_empty() {
                        self.out.push(Block::P(with_indent(Paragraph::new(), indent).add_run(Run::new().add_text(text))));
                    }
                }
            }
        }
    }

    fn list<'a>(&mut self, node: &'a AstNode<'a>, kind: ListType, start: usize, level: usize, indent: i32) {
        let num = match kind {
            ListType::Bullet => BULLET_NUM,
            ListType::Ordered => {
                // Every numbered list counts from its own start.
                self.next_num += 1;
                let id = self.next_num;
                let mut n = Numbering::new(id, ORDERED_ABSTRACT);
                for l in 0..9 {
                    n = n.add_override(LevelOverride::new(l).start(if l == level { start } else { 1 }));
                }
                self.numberings.push(n);
                id
            }
        };
        let level = level.min(8);
        for item in node.children() {
            let task = match &item.data.borrow().value {
                NodeValue::TaskItem(t) => Some(t.symbol.is_some()),
                _ => None,
            };
            let mut first = true;
            for block in item.children() {
                let value = block.data.borrow().value.clone();
                match value {
                    NodeValue::Paragraph if first => {
                        first = false;
                        let mut p = Paragraph::new();
                        if let Some(done) = task {
                            // A task is its box, not a bullet.
                            p = with_indent(p, item_indent(indent, level)).add_run(Run::new().add_text(if done { "\u{2611} " } else { "\u{2610} " }));
                        } else {
                            p = p.numbering(NumberingId::new(num), IndentLevel::new(level));
                        }
                        let p = self.paragraph(block, p);
                        self.out.push(Block::P(p));
                    }
                    NodeValue::List(l) => self.list(block, l.list_type, l.start, level + 1, indent),
                    // Everything else in the item (a later paragraph, a heading, code, a quote, a table, a rule, math,
                    // raw HTML) sits at the item's text.
                    _ => {
                        first = false;
                        self.block(block, item_indent(indent, level), false);
                    }
                }
            }
        }
    }

    fn table<'a>(&mut self, node: &'a AstNode<'a>, aligns: &[TableAlignment]) -> Table {
        let mut rows = Vec::new();
        for row in node.children() {
            let header = matches!(row.data.borrow().value, NodeValue::TableRow(true));
            let mut cells = Vec::new();
            for (i, cell) in row.children().enumerate() {
                let mut p = Paragraph::new();
                p = match aligns.get(i) {
                    Some(TableAlignment::Center) => p.align(AlignmentType::Center),
                    Some(TableAlignment::Right) => p.align(AlignmentType::Right),
                    _ => p,
                };
                let mut items = Vec::new();
                self.inlines(cell, Fmt { bold: header, ..Fmt::default() }, &mut items);
                let mut c = TableCell::new().add_paragraph(add_inlines(p, items));
                if header {
                    c = c.shading(Shading::new().fill(dawn_hex("colors", "--bg-panel")));
                }
                cells.push(c);
            }
            rows.push(TableRow::new(cells));
        }
        Table::new(rows)
    }
}

fn add_inlines(mut p: Paragraph, items: Vec<Inline>) -> Paragraph {
    for i in items {
        p = match i {
            Inline::Run(r) => p.add_run(r),
            Inline::Link(l) => p.add_hyperlink(l),
        };
    }
    p
}

/// Where the text of a list item at `level` starts (the numbering's own indent, see `numbering_levels`).
fn item_indent(indent: i32, level: usize) -> i32 {
    indent + LEVEL_INDENT * (level as i32 + 2)
}

/// The words of raw HTML: tags removed, scripts and style sheets left out entirely, a few entities decoded.
fn html_text(html: &str) -> String {
    use std::sync::OnceLock;
    static SKIP: OnceLock<regex::Regex> = OnceLock::new();
    static TAG: OnceLock<regex::Regex> = OnceLock::new();
    let skip = SKIP.get_or_init(|| regex::Regex::new(r"(?is)<script\b.*?(?:</script\s*>|$)|<style\b.*?(?:</style\s*>|$)|<template\b.*?(?:</template\s*>|$)").expect("skip pattern"));
    let tag = TAG.get_or_init(|| regex::Regex::new(r"(?s)<!--.*?(-->|$)|<[^>]*>?").expect("tag pattern"));
    let kept = skip.replace_all(html, " ");
    let text = tag.replace_all(&kept, " ").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&nbsp;", " ").replace("&amp;", "&");
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn with_indent(p: Paragraph, indent: i32) -> Paragraph {
    if indent > 0 {
        p.indent(Some(indent), None, None, None)
    } else {
        p
    }
}

/// Width and height in pixels from a PNG, GIF or JPEG header.
pub fn image_size(b: &[u8]) -> Option<(u32, u32)> {
    let be32 = |i: usize| b.get(i..i + 4).map(|s| u32::from_be_bytes([s[0], s[1], s[2], s[3]]));
    let be16 = |i: usize| b.get(i..i + 2).map(|s| u32::from(u16::from_be_bytes([s[0], s[1]])));
    let (w, h) = match image_mime(b)? {
        "image/png" => (be32(16)?, be32(20)?),
        "image/gif" => (u32::from(u16::from_le_bytes([*b.get(6)?, *b.get(7)?])), u32::from(u16::from_le_bytes([*b.get(8)?, *b.get(9)?]))),
        "image/jpeg" => {
            let mut i = 2;
            loop {
                if *b.get(i)? != 0xff {
                    return None;
                }
                let marker = *b.get(i + 1)?;
                let len = be16(i + 2)? as usize;
                // Start of frame (baseline, progressive, ...), not DHT (C4), JPG (C8) or DAC (CC).
                if (0xc0..=0xcf).contains(&marker) && !matches!(marker, 0xc4 | 0xc8 | 0xcc) {
                    break (be16(i + 7)?, be16(i + 5)?);
                }
                i += 2 + len;
            }
        }
        _ => return None,
    };
    (w > 0 && h > 0 && w <= 65_535 && h <= 65_535).then_some((w, h))
}

fn heading_style(level: usize, size_half_points: usize) -> Style {
    Style::new(format!("Heading{level}"), StyleType::Paragraph)
        .name(format!("heading {level}"))
        .based_on("Normal")
        .next("Normal")
        .q_format(true)
        .bold()
        .size(size_half_points)
        .outline_lvl(level - 1)
}

fn numbering_levels(mut a: AbstractNumbering, ordered: bool) -> AbstractNumbering {
    const BULLETS: [&str; 3] = ["\u{2022}", "\u{25e6}", "\u{25aa}"];
    for l in 0..9 {
        let (format, text) = if ordered { ("decimal", format!("%{}.", l + 1)) } else { ("bullet", BULLETS[l % 3].to_owned()) };
        a = a.add_level(
            Level::new(l, Start::new(1), NumberFormat::new(format), LevelText::new(text), LevelJc::new("left"))
                .indent(Some(LEVEL_INDENT * (l as i32 + 2)), Some(SpecialIndentType::Hanging(LEVEL_INDENT)), None, None),
        );
    }
    a
}

/// `text` without the characters XML 1.0 cannot hold (C0 controls other than tab, LF and CR; U+FFFE, U+FFFF): Word
/// refuses a file that has them (T23).
fn xml_safe(text: &str) -> std::borrow::Cow<'_, str> {
    let bad = |c: char| (c < ' ' && !matches!(c, '\t' | '\n' | '\r')) || matches!(c, '\u{FFFE}' | '\u{FFFF}');
    if text.contains(bad) {
        text.chars().filter(|&c| !bad(c)).collect::<String>().into()
    } else {
        text.into()
    }
}

/// The Word file for `text` (Markdown). `dir` is the document's folder, for its images.
pub fn build_docx(text: &str, dir: Option<&Path>) -> Result<Vec<u8>, String> {
    let text = xml_safe(text);
    let (front, body) = split_front_matter(&text);
    let opts = RenderOpts { sourcepos: false, ..RenderOpts::default() };
    let options = comrak_options(&opts);
    let arena = Arena::new();
    let body = limit_nesting(&body);
    let root = parse_document(&arena, &body, &options);
    let mono = token_font("--font-mono");
    let mut ctx = Ctx { dir: dir.map(Path::to_path_buf), total: 0, mono, next_num: BULLET_NUM, numberings: Vec::new(), out: Vec::new() };

    let has_h1 = root.descendants().any(|n| matches!(n.data.borrow().value, NodeValue::Heading(h) if h.level == 1));
    if !has_h1 {
        if let Some(title) = front.as_ref().and_then(|f| f.entries.iter().find(|(k, _)| k.eq_ignore_ascii_case("title"))).map(|(_, v)| v.clone()).filter(|t| !t.trim().is_empty()) {
            ctx.out.push(Block::P(Paragraph::new().style("Heading1").add_run(Run::new().add_text(title))));
        }
    }
    ctx.blocks(root, 0, false);

    let mono_fonts = || RunFonts::new().ascii(&ctx.mono).hi_ansi(&ctx.mono).cs(&ctx.mono).east_asia(&ctx.mono);
    let mut doc = Docx::new()
        .add_style(Style::new("Normal", StyleType::Paragraph).name("Normal").q_format(true))
        .add_style(heading_style(1, 40))
        .add_style(heading_style(2, 32))
        .add_style(heading_style(3, 28))
        .add_style(heading_style(4, 24))
        .add_style(heading_style(5, 22).italic())
        .add_style(heading_style(6, 22))
        .add_style(Style::new("Code", StyleType::Paragraph).name("Code").based_on("Normal").fonts(mono_fonts()).size(19))
        .add_style(Style::new("CodeChar", StyleType::Character).name("Code Char").fonts(mono_fonts()).size(19))
        .add_style(Style::new("Quote", StyleType::Paragraph).name("Quote").based_on("Normal").italic().indent(Some(LEVEL_INDENT), None, None, None))
        .add_style(Style::new("Rule", StyleType::Paragraph).name("Rule").based_on("Normal"))
        .add_style(Style::new("Hyperlink", StyleType::Character).name("Hyperlink").color(dawn_hex("preview", "--prose-link")).underline("single"))
        .add_abstract_numbering(numbering_levels(AbstractNumbering::new(BULLET_ABSTRACT), false))
        .add_abstract_numbering(numbering_levels(AbstractNumbering::new(ORDERED_ABSTRACT), true))
        .add_numbering(Numbering::new(BULLET_NUM, BULLET_ABSTRACT));
    for n in std::mem::take(&mut ctx.numberings) {
        doc = doc.add_numbering(n);
    }
    for b in ctx.out {
        doc = match b {
            Block::P(p) => doc.add_paragraph(p),
            Block::T(t) => doc.add_table(t),
        };
    }
    let mut buf = std::io::Cursor::new(Vec::new());
    doc.build().pack(&mut buf).map_err(|_| "io".to_string())?;
    Ok(buf.into_inner())
}

/// Ask where to save `<stem>.docx`, then write the Word file of `text` there.
#[tauri::command]
pub async fn export_docx(app: crate::host::AppHandle, text: String, title: String, doc_path: Option<PathBuf>) -> Result<ExportResult, String> {
    super::export_html::check_doc_path(&app, doc_path.as_deref())?;
    if text.len() > super::export_html::MAX_HTML {
        return Err("too-large".into());
    }
    let dir = doc_path.as_deref().and_then(Path::parent).map(Path::to_path_buf);
    super::export_html::save_export(&app, doc_path, &title, "docx", move || build_docx(&text, dir.as_deref())).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn part(docx: &[u8], name: &str) -> String {
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(docx)).unwrap();
        let mut s = String::new();
        zip.by_name(name).unwrap().read_to_string(&mut s).unwrap();
        s
    }

    const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, b'I', b'H', b'D', b'R', 0, 0, 0, 4, 0, 0, 0, 2, 8, 6, 0, 0, 0];

    /// T23: characters XML 1.0 cannot hold (U+000B, U+000C and the other C0 controls bar tab, LF, CR) would make
    /// Word refuse the file; they are dropped, the text around them kept.
    #[test]
    fn control_characters_that_xml_cannot_hold_are_dropped() {
        let md = "# T\u{c}itle\n\nform\u{b}feed \u{1}x\ttab\n\n```\ncode\u{c}\n```\n";
        let docx = build_docx(md, None).unwrap();
        let xml = part(&docx, "word/document.xml");
        for bad in ['\u{1}', '\u{b}', '\u{c}'] {
            assert!(!xml.contains(bad), "{bad:?} left in {xml}");
        }
        assert!(xml.contains("Title") && xml.contains("formfeed x") && xml.contains("code"), "{xml}");
    }

    #[test]
    fn highlighted_text_is_highlighted_in_word() {
        let xml = part(&build_docx("a ==bright **bold**== b", None).unwrap(), "word/document.xml");
        assert_eq!(xml.matches("<w:highlight w:val=\"yellow\"").count(), 2, "{xml}");
        assert!(!xml.contains("=="), "{xml}");
    }

    #[test]
    fn headings_tables_links_and_nested_lists() {
        let md = "# Title\n\n## Sub\n\nSome **bold** *it* ~~gone~~ `code` [site](https://example.com/x).\n\n| A | B |\n|---|--:|\n| 1 | 2 |\n\n- one\n  - nested\n    1. deep\n- two\n\n3. three\n4. four\n";
        let docx = build_docx(md, None).unwrap();
        let xml = part(&docx, "word/document.xml");
        assert!(xml.contains("<w:pStyle w:val=\"Heading1\" />") || xml.contains("<w:pStyle w:val=\"Heading1\"/>"), "{xml}");
        assert!(xml.contains("w:val=\"Heading2\""));
        assert!(xml.contains("<w:tbl>"), "{xml}");
        assert!(xml.contains("<w:hyperlink"), "{xml}");
        let rels = part(&docx, "word/_rels/document.xml.rels");
        assert!(rels.contains("https://example.com/x") && rels.contains("TargetMode=\"External\""), "{rels}");
        // Nested list: level 0, 1 and 2 items.
        for l in 0..3 {
            assert!(xml.contains(&format!("<w:ilvl w:val=\"{l}\" />")) || xml.contains(&format!("<w:ilvl w:val=\"{l}\"/>")), "level {l}: {xml}");
        }
        assert!(xml.contains("<w:b />") || xml.contains("<w:b/>"));
        assert!(xml.contains("<w:i />") || xml.contains("<w:i/>"));
        assert!(xml.contains("<w:strike />") || xml.contains("<w:strike/>"));
        assert!(xml.contains("w:val=\"CodeChar\""));
        let styles = part(&docx, "word/styles.xml");
        assert!(styles.contains("w:styleId=\"Heading1\"") && styles.contains("w:styleId=\"Code\""), "{styles}");
        let numbering = part(&docx, "word/numbering.xml");
        assert!(numbering.contains("w:val=\"bullet\"") && numbering.contains("w:val=\"decimal\"") && numbering.contains("<w:startOverride w:val=\"3\""), "{numbering}");
    }

    #[test]
    fn code_math_mermaid_tasks_and_front_matter() {
        let md = "---\ntitle: From Front\nauthor: me\n---\n\n```rust\nfn main() {}\n```\n\n```mermaid\ngraph TD; A-->B\n```\n\n$$\nx^2\n$$\n\n- [ ] todo\n- [x] done\n\n<script>alert(1)</script>\n";
        let xml = part(&build_docx(md, None).unwrap(), "word/document.xml");
        assert!(xml.contains("From Front") && xml.contains("w:val=\"Heading1\""), "{xml}");
        assert!(!xml.contains("author"), "{xml}");
        assert!(xml.contains("fn main() {}") && xml.contains("graph TD; A--&gt;B") && xml.contains("x^2"), "{xml}");
        assert!(xml.contains("w:val=\"Code\""));
        assert!(xml.contains('\u{2610}') && xml.contains('\u{2611}'));
        assert!(!xml.contains("alert"));
        // With a level 1 heading of its own, the title is not added.
        let xml = part(&build_docx("---\ntitle: T\n---\n# Own\n", None).unwrap(), "word/document.xml");
        assert!(!xml.contains(">T<") && xml.contains("Own"));
    }

    #[test]
    fn images_inside_the_folder_are_embedded_others_are_alt_text() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("doc");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.png"), PNG).unwrap();
        std::fs::write(root.path().join("out.png"), PNG).unwrap();
        let docx = build_docx("![In](a.png) ![Out](../out.png) ![Far](https://e.com/x.png)", Some(&dir)).unwrap();
        let xml = part(&docx, "word/document.xml");
        assert_eq!(xml.matches("<w:drawing>").count(), 1, "{xml}");
        assert!(xml.contains("Out") && xml.contains("Far"));
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(&docx)).unwrap();
        let media: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().to_owned()).filter(|n| n.starts_with("word/media/") && !n.ends_with('/')).collect();
        assert_eq!(media.len(), 1, "{media:?}");
    }

    /// The paragraph (`<w:p>...</w:p>`) holding `text`.
    fn para_with<'x>(xml: &'x str, text: &str) -> &'x str {
        let at = xml.find(text).unwrap_or_else(|| panic!("{text} is missing: {xml}"));
        let start = xml[..at].rfind("<w:p>").or_else(|| xml[..at].rfind("<w:p ")).unwrap();
        let end = at + xml[at..].find("</w:p>").unwrap();
        &xml[start..end]
    }

    #[test]
    fn a_heading_inside_a_list_item_is_kept_at_the_item_level() {
        let xml = part(&build_docx("- item

  ## Inner heading

  after
", None).unwrap(), "word/document.xml");
        let p = para_with(&xml, "Inner heading");
        assert!(p.contains("w:val=\"Heading2\""), "{p}");
        assert!(p.contains("<w:ind w:left=\"720\""), "{p}");
        assert!(xml.contains("after"));
    }

    #[test]
    fn a_code_block_inside_a_list_item_is_kept() {
        let xml = part(&build_docx("1. step

   ```sh
   npm install
   ```
", None).unwrap(), "word/document.xml");
        let p = para_with(&xml, "npm install");
        assert!(p.contains("w:val=\"Code\"") && p.contains("<w:ind w:left=\"720\""), "{p}");
    }

    #[test]
    fn a_block_quote_inside_a_list_item_is_kept() {
        let xml = part(&build_docx("- item

  > quoted words
", None).unwrap(), "word/document.xml");
        let p = para_with(&xml, "quoted words");
        assert!(p.contains("w:val=\"Quote\"") && p.contains("<w:ind w:left=\"1080\""), "{p}");
    }

    #[test]
    fn every_other_block_inside_a_list_item_is_kept() {
        let md = "- item

  | A | B |
  |---|---|
  | t1 | t2 |

  ---

  $$
  y^3
  $$

  ```mermaid
  graph LR; Q-->R
  ```

  <div>raw words</div>

  - nested

    ### Deep heading
";
        let xml = part(&build_docx(md, None).unwrap(), "word/document.xml");
        for want in ["t1", "y^3", "graph LR; Q--&gt;R", "raw words", "nested", "Deep heading"] {
            assert!(xml.contains(want), "{want}: {xml}");
        }
        assert!(xml.contains("<w:tbl>"));
        assert!(para_with(&xml, "Deep heading").contains("w:val=\"Heading3\""));
        // The thematic break is a paragraph of its own (the Rule style), not lost.
        assert!(xml.contains("w:val=\"Rule\""), "{xml}");
        // Script in raw HTML is still not carried over.
        let xml = part(&build_docx("- item

  <script>alert(1)</script>
", None).unwrap(), "word/document.xml");
        assert!(!xml.contains("alert"));
    }

    #[test]
    fn image_sizes_from_headers() {
        assert_eq!(image_size(PNG), Some((4, 2)));
        assert_eq!(image_size(b"GIF89a\x05\x00\x03\x00"), Some((5, 3)));
        let jpeg = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 7, 0, 9, 3];
        assert_eq!(image_size(&jpeg), Some((9, 7)));
        assert_eq!(image_size(b"nope"), None);
    }

    #[test]
    fn the_code_font_comes_from_the_tokens() {
        assert!(!token_font("--font-mono").is_empty());
        assert!(TOKENS_CSS.contains(&token_font("--font-mono")));
    }
}

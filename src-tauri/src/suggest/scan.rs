//! What the checks share: the kinds of block the editor sends, which bytes of a block are prose, where the words
//! are, and a map from byte offsets to the UTF-16 offsets the editor uses.
//!
//! Masking keeps every byte offset: a byte that is not prose becomes a space (a newline stays a newline), so a
//! position found in the masked text is a position in the real text.
use regex::Regex;
use std::cell::OnceCell;
use std::sync::OnceLock;

/// The top-level block kinds the editor sends: the Lezer node name, a heading's level left off.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Kind {
    Paragraph,
    AtxHeading,
    SetextHeading,
    FencedCode,
    CodeBlock,
    Quote,
    List,
    Table,
    Html,
    Reference,
    Other,
}

impl Kind {
    pub fn parse(name: &str) -> Kind {
        match name {
            "Paragraph" => Kind::Paragraph,
            "ATXHeading" => Kind::AtxHeading,
            "SetextHeading" => Kind::SetextHeading,
            "FencedCode" => Kind::FencedCode,
            "CodeBlock" => Kind::CodeBlock,
            "Blockquote" => Kind::Quote,
            "List" | "BulletList" | "OrderedList" => Kind::List,
            "Table" => Kind::Table,
            "HTMLBlock" | "CommentBlock" | "ProcessingInstructionBlock" => Kind::Html,
            "LinkReference" => Kind::Reference,
            _ => Kind::Other,
        }
    }
    /// Text that is not prose at all.
    pub fn is_code(self) -> bool {
        matches!(self, Kind::FencedCode | Kind::CodeBlock | Kind::Html)
    }
    pub fn is_heading(self) -> bool {
        matches!(self, Kind::AtxHeading | Kind::SetextHeading)
    }
}

pub fn blank(bytes: &mut [u8], from: usize, to: usize) {
    let n = bytes.len();
    for b in &mut bytes[from.min(n)..to.min(n)] {
        if *b != b'\n' && *b != b'\r' {
            *b = b' ';
        }
    }
}

fn to_string(bytes: Vec<u8>, original: &str) -> String {
    String::from_utf8(bytes).unwrap_or_else(|_| original.to_string())
}

/// The line starts of `text` as (start, end) byte pairs, the end before the line break.
pub fn lines(text: &str) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut at = 0;
    for part in text.split_inclusive('\n') {
        let end = at + part.trim_end_matches(['\n', '\r']).len();
        out.push((at, end));
        at += part.len();
    }
    out
}

/// A fence line (inside a quote or a list too): its character and length.
pub fn fence_of(line: &str) -> Option<(u8, usize, usize)> {
    let mut rest = line.trim_start_matches([' ', '\t', '>']);
    // A list marker may come before the fence (`- ```js`).
    let bytes = rest.as_bytes();
    if bytes.len() > 1 && matches!(bytes[0], b'-' | b'*' | b'+') && bytes[1] == b' ' {
        rest = rest[2..].trim_start();
    } else if let Some(d) = rest.find(['.', ')']) {
        if d > 0 && d <= 9 && rest[..d].bytes().all(|b| b.is_ascii_digit()) && rest[d + 1..].starts_with(' ') {
            rest = rest[d + 2..].trim_start();
        }
    }
    let b = rest.as_bytes();
    let c = *b.first()?;
    if c != b'`' && c != b'~' {
        return None;
    }
    let n = b.iter().take_while(|&&x| x == c).count();
    if n < 3 {
        return None;
    }
    // A backtick fence's info string cannot hold a backtick.
    if c == b'`' && rest[n..].contains('`') {
        return None;
    }
    Some((c, n, line.len() - rest.len()))
}

/// `text` with code taken out: nested fenced blocks (in a quote or a list) and inline code spans. Every code byte is
/// a space; line breaks stay.
pub fn code_masked(text: &str, kind: Kind) -> Vec<u8> {
    let mut b = text.as_bytes().to_vec();
    if kind.is_code() {
        let n = b.len();
        blank(&mut b, 0, n);
        return b;
    }
    // Fences inside containers.
    let mut open: Option<(u8, usize)> = None;
    for (s, e) in lines(text) {
        let line = &text[s..e];
        match (open, fence_of(line)) {
            (None, Some((c, n, _))) => {
                open = Some((c, n));
                blank(&mut b, s, e);
            }
            (Some((c, n)), Some((c2, n2, _))) if c == c2 && n2 >= n && line.trim_start_matches([' ', '\t', '>']).trim_end().len() == n2 => {
                open = None;
                blank(&mut b, s, e);
            }
            (Some(_), _) => blank(&mut b, s, e),
            _ => {}
        }
    }
    // Inline code spans: a run of backticks closes at the next run of the same length.
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'\\' {
            i += 2;
            continue;
        }
        if b[i] != b'`' {
            i += 1;
            continue;
        }
        let start = i;
        while i < b.len() && b[i] == b'`' {
            i += 1;
        }
        let n = i - start;
        let mut j = i;
        let mut close = None;
        while j < b.len() {
            if b[j] == b'`' {
                let s = j;
                while j < b.len() && b[j] == b'`' {
                    j += 1;
                }
                if j - s == n {
                    close = Some(j);
                    break;
                }
            } else {
                j += 1;
            }
        }
        if let Some(end) = close {
            blank(&mut b, start, end);
            i = end;
        }
    }
    b
}

fn re(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("a fixed pattern"))
}

static ID_ATTRS: OnceLock<Regex> = OnceLock::new();
static FOOTNOTE_DEFS: OnceLock<Regex> = OnceLock::new();

/// The anchors of a document besides its headings, in the forms the preview gives them: the `id` and `name` values of
/// its HTML (the preview prefixes ids with `user-content-`, and both forms are valid targets) and the targets of its
/// footnotes (`fn-x` and `fnref-x`, with the same prefix).
pub fn extra_anchors(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut add = |name: &str| {
        for n in [name.to_string(), format!("user-content-{name}")] {
            if !out.contains(&n) {
                out.push(n);
            }
        }
    };
    let attrs = re(&ID_ATTRS, r#"(?i)<[a-z][^<>]*?\s(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))"#);
    for c in attrs.captures_iter(text) {
        if let Some(v) = c.get(1).or(c.get(2)).or(c.get(3)) {
            if !v.as_str().is_empty() {
                add(v.as_str());
            }
        }
    }
    let defs = re(&FOOTNOTE_DEFS, r"(?m)^ {0,3}\[\^([^\]\s]+)\]:");
    for c in defs.captures_iter(text) {
        add(&format!("fn-{}", &c[1]));
        add(&format!("fnref-{}", &c[1]));
    }
    out
}

static TAGS: OnceLock<Regex> = OnceLock::new();
static URLS: OnceLock<Regex> = OnceLock::new();
static EMAILS: OnceLock<Regex> = OnceLock::new();
static SHORTCODES: OnceLock<Regex> = OnceLock::new();
static ENTITIES: OnceLock<Regex> = OnceLock::new();

/// Where a `$...$` or `$$...$$` span starts and ends in `b` (blanked bytes are spaces and never open one).
fn math_spans(b: &[u8]) -> Vec<(usize, usize)> {
    let n = b.len();
    let mut out = Vec::new();
    let mut i = 0;
    let space = |c: u8| c == b' ' || c == b'\t' || c == b'\n' || c == b'\r';
    while i < n {
        if b[i] == b'\\' {
            i += 2;
            continue;
        }
        if b[i] != b'$' {
            i += 1;
            continue;
        }
        if i + 1 < n && b[i + 1] == b'$' {
            match b[i + 2..].windows(2).position(|w| w == b"$$") {
                Some(p) => {
                    let end = i + 2 + p + 2;
                    out.push((i, end));
                    i = end;
                }
                None => i += 2,
            }
            continue;
        }
        if i + 1 < n && !space(b[i + 1]) {
            let mut j = i + 1;
            let mut found = None;
            while j < n {
                if b[j] == b'\\' {
                    j += 2;
                    continue;
                }
                if b[j] == b'$' && !space(b[j - 1]) && !(j + 1 < n && b[j + 1].is_ascii_digit()) {
                    found = Some(j + 1);
                    break;
                }
                j += 1;
            }
            if let Some(end) = found {
                out.push((i, end));
                i = end;
                continue;
            }
        }
        i += 1;
    }
    out
}

/// `text` with everything that is not prose taken out: code (see `code_masked`), math, HTML tags, link addresses, URLs,
/// e-mail addresses, emoji shortcodes and character references.
pub fn prose_masked(text: &str, kind: Kind) -> String {
    let mut b = code_masked(text, kind);
    if kind == Kind::Reference {
        let n = b.len();
        blank(&mut b, 0, n);
        return to_string(b, text);
    }
    for (f, t) in math_spans(&b) {
        blank(&mut b, f, t);
    }
    let after_math = String::from_utf8_lossy(&b).into_owned();
    let tags = re(&TAGS, r"<!--[\s\S]*?-->|</?[A-Za-z][^<>\n]*>");
    for m in tags.find_iter(&after_math) {
        blank(&mut b, m.start(), m.end());
    }
    // Link addresses `](...)` and reference labels `][...]`.
    let mut i = 0;
    while i + 1 < b.len() {
        if b[i] == b']' && b[i + 1] == b'(' {
            if let Some(end) = crate::suggest::links::dest_end(&b, i + 2) {
                blank(&mut b, i + 2, end);
                i = end;
                continue;
            }
        } else if b[i] == b']' && b[i + 1] == b'[' {
            if let Some(p) = b[i + 2..].iter().position(|&c| c == b']' || c == b'\n') {
                if b[i + 2 + p] == b']' {
                    blank(&mut b, i + 2, i + 2 + p);
                }
            }
        }
        i += 1;
    }
    let s = String::from_utf8_lossy(&b).into_owned();
    for m in re(&URLS, r"(?i)\b(?:https?|ftp|file)://[^\s<>]+|\bwww\.[^\s<>]+|\bmailto:[^\s<>]+").find_iter(&s) {
        blank(&mut b, m.start(), m.end());
    }
    for m in re(&EMAILS, r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+").find_iter(&s) {
        blank(&mut b, m.start(), m.end());
    }
    for c in re(&SHORTCODES, r"(?:^|[\s(])(:[a-z0-9_+-]+:)").captures_iter(&s) {
        if let Some(m) = c.get(1) {
            blank(&mut b, m.start(), m.end());
        }
    }
    for m in re(&ENTITIES, r"&(?:#[0-9]+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]+);").find_iter(&s) {
        blank(&mut b, m.start(), m.end());
    }
    to_string(b, text)
}

/// A word in masked text: byte offsets, `[start, end)`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Token {
    pub start: usize,
    pub end: usize,
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || ('\u{300}'..='\u{36f}').contains(&c)
}

/// The words of `s`: runs of letters and digits, with an apostrophe kept between two letters; a hyphen ends a word.
pub fn tokens(s: &str) -> Vec<Token> {
    let mut out = Vec::new();
    let chars: Vec<(usize, char)> = s.char_indices().collect();
    let mut i = 0;
    while i < chars.len() {
        if !is_word_char(chars[i].1) {
            i += 1;
            continue;
        }
        let start = chars[i].0;
        let mut j = i;
        while j < chars.len() {
            let c = chars[j].1;
            if is_word_char(c) {
                j += 1;
            } else if (c == '\'' || c == '\u{2019}') && j > i && j + 1 < chars.len() && chars[j - 1].1.is_alphabetic() && chars[j + 1].1.is_alphabetic() {
                j += 1;
            } else {
                break;
            }
        }
        let end = if j < chars.len() { chars[j].0 } else { s.len() };
        out.push(Token { start, end });
        i = j;
    }
    out
}

/// Is this word one to look up in the dictionary? Not a name with digits or underscores, not a short capitalised
/// abbreviation, not camelCase, not a file name or an address piece.
pub fn checkable(s: &str, t: Token) -> bool {
    let w = &s[t.start..t.end];
    let letters = w.chars().filter(|c| c.is_alphabetic()).count();
    if letters < 2 || w.chars().any(|c| c.is_ascii_digit() || c == '_' || c.is_numeric()) {
        return false;
    }
    let count = w.chars().count();
    if count <= 5 && w.chars().all(|c| !c.is_lowercase()) {
        return false;
    }
    let cs: Vec<char> = w.chars().collect();
    if cs.windows(2).any(|p| p[0].is_lowercase() && p[1].is_uppercase()) {
        return false;
    }
    let before = s[..t.start].chars().next_back();
    let after = s[t.end..].chars().next();
    let before2 = s[..t.start].chars().rev().nth(1);
    let after2 = s[t.end..].chars().nth(1);
    if matches!(before, Some('/' | '\\' | '@' | '#' | '~')) || matches!(after, Some('/' | '\\' | '@')) {
        return false;
    }
    if before == Some('.') && before2.is_some_and(|c| c.is_alphanumeric()) {
        return false;
    }
    if after == Some('.') && after2.is_some_and(|c| c.is_alphanumeric()) {
        return false;
    }
    true
}

/// Byte offsets to UTF-16 offsets (what CodeMirror counts in) for one text.
pub struct Utf16<'a> {
    text: &'a str,
    ascii: bool,
    map: OnceCell<Vec<u32>>,
}

impl<'a> Utf16<'a> {
    pub fn new(text: &'a str) -> Self {
        Utf16 { text, ascii: text.is_ascii(), map: OnceCell::new() }
    }
    pub fn at(&self, byte: usize) -> u32 {
        if self.ascii {
            return byte as u32;
        }
        let map = self.map.get_or_init(|| {
            let mut m = vec![0u32; self.text.len() + 1];
            let mut u = 0u32;
            for (i, c) in self.text.char_indices() {
                for k in 0..c.len_utf8() {
                    m[i + k] = u;
                }
                u += c.len_utf16() as u32;
            }
            m[self.text.len()] = u;
            m
        });
        map[byte.min(self.text.len())]
    }
}

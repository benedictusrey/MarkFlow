//! Inline links and images in a block: where the address is written, and what it points at.
use std::sync::OnceLock;

/// An inline link or image. All positions are byte offsets in the block.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Link {
    pub image: bool,
    /// The `[` (the `!` of an image is one byte before it).
    pub open: usize,
    /// The text between the brackets.
    pub text: (usize, usize),
    /// The address as written, without the `<` `>` it may be wrapped in.
    pub dest: (usize, usize),
    /// Whether the address was written inside `<` `>`.
    pub wrapped: bool,
    /// After the closing `)`.
    pub end: usize,
}

fn is_space(c: u8) -> bool {
    matches!(c, b' ' | b'\t' | b'\n' | b'\r')
}

/// The address and the optional title of a link, from just after `(`. Gives the address, whether it is wrapped, and
/// the position of the closing `)`.
fn parse_dest(b: &[u8], from: usize) -> Option<((usize, usize), bool, usize)> {
    let n = b.len();
    let mut i = from;
    while i < n && is_space(b[i]) {
        i += 1;
    }
    if i >= n {
        return None;
    }
    let (dest, wrapped);
    if b[i] == b')' {
        return Some(((i, i), false, i));
    }
    if b[i] == b'<' {
        let mut j = i + 1;
        while j < n && b[j] != b'>' && b[j] != b'\n' {
            if b[j] == b'\\' {
                j += 1;
            }
            j += 1;
        }
        if j >= n || b[j] != b'>' {
            return None;
        }
        dest = (i + 1, j);
        wrapped = true;
        i = j + 1;
    } else {
        let mut depth = 0usize;
        let mut j = i;
        while j < n {
            let c = b[j];
            if c == b'\\' && j + 1 < n {
                j += 2;
                continue;
            }
            if is_space(c) {
                break;
            }
            if c == b'(' {
                depth += 1;
            } else if c == b')' {
                if depth == 0 {
                    break;
                }
                depth -= 1;
            }
            j += 1;
        }
        dest = (i, j);
        wrapped = false;
        i = j;
    }
    while i < n && is_space(b[i]) {
        i += 1;
    }
    if i < n && matches!(b[i], b'"' | b'\'' | b'(') {
        let closer = if b[i] == b'(' { b')' } else { b[i] };
        let mut k = i + 1;
        while k < n && b[k] != closer {
            if b[k] == b'\\' {
                k += 1;
            }
            k += 1;
        }
        if k >= n {
            return None;
        }
        i = k + 1;
        while i < n && is_space(b[i]) {
            i += 1;
        }
    }
    if i < n && b[i] == b')' {
        Some((dest, wrapped, i))
    } else {
        None
    }
}

/// Where the address part of a link that starts at `from` (just after `](`) ends: the position of its `)`.
pub fn dest_end(b: &[u8], from: usize) -> Option<usize> {
    parse_dest(b, from).map(|(_, _, close)| close)
}

/// Every inline link and image of `b` (code already blanked out), nested ones included.
pub fn parse_links(b: &[u8]) -> Vec<Link> {
    let n = b.len();
    let mut out = Vec::new();
    let mut consumed: Vec<(usize, usize)> = Vec::new();
    let mut i = 0;
    while i < n {
        if b[i] == b'\\' {
            i += 2;
            continue;
        }
        if b[i] == b'[' && !consumed.iter().any(|&(f, t)| i >= f && i < t) {
            let image = i > 0 && b[i - 1] == b'!' && !(i > 1 && b[i - 2] == b'\\');
            let mut depth = 1;
            let mut j = i + 1;
            while j < n {
                match b[j] {
                    b'\\' => j += 1,
                    b'[' => depth += 1,
                    b']' => {
                        depth -= 1;
                        if depth == 0 {
                            break;
                        }
                    }
                    _ => {}
                }
                j += 1;
            }
            if j + 1 < n && b[j] == b']' && b[j + 1] == b'(' {
                if let Some((dest, wrapped, close)) = parse_dest(b, j + 2) {
                    out.push(Link { image, open: i, text: (i + 1, j), dest, wrapped, end: close + 1 });
                    consumed.push((j + 2, close));
                }
            }
        }
        i += 1;
    }
    out
}

/// The address of a link reference definition (`[label]: address "title"`) that starts the block: the address
/// range and whether it was wrapped.
pub fn reference_dest(text: &str) -> Option<((usize, usize), bool)> {
    let first_end = text.find('\n').unwrap_or(text.len());
    let line = &text[..first_end];
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() && bytes[i] == b' ' && i < 3 {
        i += 1;
    }
    if bytes.get(i) != Some(&b'[') {
        return None;
    }
    let close = line[i..].find("]:")? + i;
    let mut p = close + 2;
    while p < bytes.len() && is_space(bytes[p]) {
        p += 1;
    }
    if p >= bytes.len() {
        return None;
    }
    if bytes[p] == b'<' {
        let q = line[p..].find('>')? + p;
        return Some(((p + 1, q), true));
    }
    let mut q = p;
    while q < bytes.len() && !is_space(bytes[q]) {
        q += 1;
    }
    Some(((p, q), false))
}

/// What an address points at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    /// Not ours to check: a web link, another scheme, an absolute or network path, or nothing.
    Skip,
    /// A heading of this document.
    Anchor(String),
    /// A file beside the document, resolved by the caller. `path` is decoded; `raw_len` is how many bytes of the
    /// address as written the path occupies; `frag` is the decoded fragment, if any.
    File { path: String, raw_len: usize, frag: Option<String> },
}

fn hex(c: u8) -> Option<u8> {
    (c as char).to_digit(16).map(|d| d as u8)
}

/// `%XX` escapes turned back into the bytes they stand for (an escape that is not valid stays as written).
pub fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| s.to_string())
}

/// The escape the editor writes for a file name (`%`, `#`, `<` and `>`).
pub fn encode_name(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    for c in name.chars() {
        match c {
            '%' => out.push_str("%25"),
            '#' => out.push_str("%23"),
            '<' => out.push_str("%3C"),
            '>' => out.push_str("%3E"),
            c => out.push(c),
        }
    }
    out
}

static SCHEME: OnceLock<regex::Regex> = OnceLock::new();

pub fn classify(raw: &str) -> Target {
    // Offsets are given from the start of `raw` as it came, blanks included.
    let lead = raw.len() - raw.trim_start().len();
    let raw = raw.trim();
    if raw.is_empty() {
        return Target::Skip;
    }
    if let Some(frag) = raw.strip_prefix('#') {
        return if frag.is_empty() { Target::Skip } else { Target::Anchor(percent_decode(frag)) };
    }
    if raw.starts_with('/') || raw.starts_with('\\') {
        return Target::Skip;
    }
    let b = raw.as_bytes();
    if b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/') {
        return Target::Skip;
    }
    if SCHEME.get_or_init(|| regex::Regex::new(r"^[A-Za-z][A-Za-z0-9+.\-]*:").expect("a fixed pattern")).is_match(raw) {
        return Target::Skip;
    }
    let (before_frag, frag) = match raw.find('#') {
        Some(i) => (&raw[..i], Some(percent_decode(&raw[i + 1..]))),
        None => (raw, None),
    };
    let path_raw = before_frag.split('?').next().unwrap_or("");
    if path_raw.is_empty() {
        return match frag {
            Some(f) if !f.is_empty() => Target::Anchor(f),
            _ => Target::Skip,
        };
    }
    Target::File { path: percent_decode(path_raw), raw_len: lead + path_raw.len(), frag: frag.filter(|f| !f.is_empty()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_links_images_and_nested_ones() {
        let text = "see [a](x.md) and ![alt](img/p.png \"t\") and [![i](p.png)](<my doc.md#h>)";
        let links = parse_links(text.as_bytes());
        let dests: Vec<_> = links.iter().map(|l| (l.image, &text[l.dest.0..l.dest.1])).collect();
        assert_eq!(dests, [(false, "x.md"), (true, "img/p.png"), (false, "my doc.md#h"), (true, "p.png")]);
        assert!(links[2].wrapped && !links[0].wrapped);
        assert_eq!(&text[links[1].text.0..links[1].text.1], "alt");
    }

    #[test]
    fn an_address_with_parentheses_and_a_broken_link_text() {
        let text = "[a](b(c).md) [not a link] (x) [open](nope";
        let links = parse_links(text.as_bytes());
        assert_eq!(links.len(), 1);
        assert_eq!(&text[links[0].dest.0..links[0].dest.1], "b(c).md");
    }

    #[test]
    fn classify_sorts_addresses() {
        assert_eq!(classify("https://x.dev/a"), Target::Skip);
        assert_eq!(classify("mailto:a@b.c"), Target::Skip);
        assert_eq!(classify("//host/share"), Target::Skip);
        assert_eq!(classify("\\\\host\\share\\a.md"), Target::Skip);
        assert_eq!(classify("C:/notes/a.md"), Target::Skip);
        assert_eq!(classify("#intro"), Target::Anchor("intro".into()));
        assert_eq!(classify("a%20b.md#x%23y"), Target::File { path: "a b.md".into(), raw_len: 8, frag: Some("x#y".into()) });
        assert_eq!(classify("dir/a.md?raw=1"), Target::File { path: "dir/a.md".into(), raw_len: 8, frag: None });
        assert_eq!(classify(""), Target::Skip);
    }

    #[test]
    fn percent_escapes_round_trip_with_the_editors_encoder() {
        assert_eq!(percent_decode(&encode_name("a#b%c<d>.md")), "a#b%c<d>.md");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz%4"), "%zz%4");
    }

    #[test]
    fn a_reference_definition_has_an_address() {
        let t = "[ref]: <my file.md> \"title\"";
        let ((f, e), wrapped) = reference_dest(t).unwrap();
        assert_eq!((&t[f..e], wrapped), ("my file.md", true));
        let t = "[ref]: other.md#a";
        let ((f, e), _) = reference_dest(t).unwrap();
        assert_eq!(&t[f..e], "other.md#a");
    }
}

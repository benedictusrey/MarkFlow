//! Text encoding and line-ending detection, decoding and encoding.
//! Text is held in memory as UTF-8 with `\n` line endings; the detected encoding, BOM and EOL are
//! remembered per document so an unedited file saves byte-identical.
use crate::error::DocError;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Enc {
    Utf8,
    Utf16Le,
    Utf16Be,
    Windows1252,
    /// Any other encoding_rs label chardetng detected.
    Other(String),
}

impl Enc {
    pub fn label(&self) -> &str {
        match self {
            Enc::Utf8 => "utf-8",
            Enc::Utf16Le => "utf-16le",
            Enc::Utf16Be => "utf-16be",
            Enc::Windows1252 => "windows-1252",
            Enc::Other(l) => l,
        }
    }
    pub fn from_label(l: &str) -> Enc {
        match l.to_ascii_lowercase().as_str() {
            "utf-8" => Enc::Utf8,
            "utf-16le" => Enc::Utf16Le,
            "utf-16be" => Enc::Utf16Be,
            "windows-1252" => Enc::Windows1252,
            _ => Enc::Other(l.to_string()),
        }
    }
}

impl Serialize for Enc {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(self.label())
    }
}
impl<'de> Deserialize<'de> for Enc {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(Enc::from_label(&String::deserialize(d)?))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Eol {
    Lf,
    Crlf,
    Cr,
}

impl Eol {
    pub fn as_str(self) -> &'static str {
        match self {
            Eol::Lf => "\n",
            Eol::Crlf => "\r\n",
            Eol::Cr => "\r",
        }
    }
}

pub struct Decoded {
    pub text: String,
    pub encoding: Enc,
    pub bom: bool,
    pub eol: Eol,
    pub mixed_eol: bool,
    /// True when saving the decoded text would change bytes beyond line endings (malformed input).
    pub lossy: bool,
}

/// Count line endings; returns the majority (ties prefer CRLF, then LF) and whether several kinds occur.
pub fn detect_eol(text: &str) -> (Eol, bool) {
    let b = text.as_bytes();
    let (mut crlf, mut lf, mut cr) = (0usize, 0usize, 0usize);
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'\r' if b.get(i + 1) == Some(&b'\n') => {
                crlf += 1;
                i += 1;
            }
            b'\r' => cr += 1,
            b'\n' => lf += 1,
            _ => {}
        }
        i += 1;
    }
    let kinds = [crlf, lf, cr].iter().filter(|&&n| n > 0).count();
    let eol = if crlf >= lf && crlf >= cr && crlf > 0 {
        Eol::Crlf
    } else if lf >= cr {
        Eol::Lf
    } else {
        Eol::Cr
    };
    (eol, kinds > 1)
}

pub fn normalize_eol(text: &str) -> String {
    if !text.contains('\r') {
        return text.to_string();
    }
    text.replace("\r\n", "\n").replace('\r', "\n")
}

pub fn apply_eol(text: &str, eol: Eol) -> String {
    let n = normalize_eol(text);
    match eol {
        Eol::Lf => n,
        other => n.replace('\n', other.as_str()),
    }
}

fn decode_utf16(bytes: &[u8], le: bool) -> Result<String, DocError> {
    if bytes.len() % 2 != 0 {
        return Err(DocError::InvalidEncoding("The file looks like UTF-16 but has an odd number of bytes.".into()));
    }
    let units = bytes.chunks_exact(2).map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) });
    Ok(char::decode_utf16(units).map(|r| r.unwrap_or('\u{FFFD}')).collect())
}

/// Encode text exactly as given (no line-ending changes).
fn encode_raw(s: &str, encoding: &Enc, bom: bool) -> Result<Vec<u8>, DocError> {
    let mut out = Vec::with_capacity(s.len() + 4);
    match encoding {
        Enc::Utf8 => {
            if bom {
                out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            }
            out.extend_from_slice(s.as_bytes());
        }
        Enc::Utf16Le | Enc::Utf16Be => {
            let le = *encoding == Enc::Utf16Le;
            if bom {
                out.extend_from_slice(if le { &[0xFF, 0xFE] } else { &[0xFE, 0xFF] });
            }
            for u in s.encode_utf16() {
                out.extend_from_slice(&if le { u.to_le_bytes() } else { u.to_be_bytes() });
            }
        }
        other => {
            let enc = encoding_rs::Encoding::for_label(other.label().as_bytes())
                .ok_or_else(|| DocError::InvalidEncoding(format!("Unknown encoding: {}", other.label())))?;
            let (bytes, used, had_errors) = enc.encode(s);
            if had_errors || used != enc {
                return Err(DocError::InvalidEncoding(format!(
                    "The text contains characters that {} cannot represent. Save as UTF-8 instead.",
                    other.label()
                )));
            }
            out.extend_from_slice(&bytes);
        }
    }
    Ok(out)
}

/// Pick the encoding for bytes that are not valid UTF-8: the detector's guess if it reproduces the
/// bytes exactly, otherwise windows-1252, which maps every byte both ways.
pub fn resolve_guess(bytes: &[u8], guess: &'static encoding_rs::Encoding) -> (Enc, String) {
    let (cow, _) = guess.decode_without_bom_handling(bytes);
    let enc = Enc::from_label(guess.name());
    if encode_raw(&cow, &enc, false).map(|b| b == bytes).unwrap_or(false) {
        return (enc, cow.into_owned());
    }
    let (cow, _) = encoding_rs::WINDOWS_1252.decode_without_bom_handling(bytes);
    (Enc::Windows1252, cow.into_owned())
}

pub fn decode(bytes: &[u8]) -> Result<Decoded, DocError> {
    let (encoding, bom, text) = if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        (Enc::Utf8, true, String::from_utf8_lossy(rest).into_owned())
    } else if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        (Enc::Utf16Le, true, decode_utf16(rest, true)?)
    } else if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        (Enc::Utf16Be, true, decode_utf16(rest, false)?)
    } else if let Ok(s) = std::str::from_utf8(bytes) {
        (Enc::Utf8, false, s.to_string())
    } else {
        let mut det = chardetng::EncodingDetector::new();
        det.feed(bytes, true);
        let (enc, text) = resolve_guess(bytes, det.guess(None, true));
        (enc, false, text)
    };
    // Line endings are compared as found, so mixed endings alone never count as lossy.
    let lossy = encode_raw(&text, &encoding, bom).map(|b| b != bytes).unwrap_or(true);
    let (eol, mixed_eol) = detect_eol(&text);
    Ok(Decoded { text: normalize_eol(&text), encoding, bom, eol, mixed_eol, lossy })
}

/// Decode `bytes` as `forced` whatever they look like (the user picked the encoding). A byte order mark that
/// belongs to that encoding is stripped and remembered. Bytes the encoding cannot map become U+FFFD and the
/// result is flagged lossy, so a later save asks before it would change them.
pub fn decode_as(bytes: &[u8], forced: &Enc) -> Result<Decoded, DocError> {
    let (bom, text) = match forced {
        Enc::Utf8 => match bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
            Some(rest) => (true, String::from_utf8_lossy(rest).into_owned()),
            None => (false, String::from_utf8_lossy(bytes).into_owned()),
        },
        Enc::Utf16Le => match bytes.strip_prefix(&[0xFF, 0xFE]) {
            Some(rest) => (true, decode_utf16(rest, true)?),
            None => (false, decode_utf16(bytes, true)?),
        },
        Enc::Utf16Be => match bytes.strip_prefix(&[0xFE, 0xFF]) {
            Some(rest) => (true, decode_utf16(rest, false)?),
            None => (false, decode_utf16(bytes, false)?),
        },
        other => {
            let enc = encoding_rs::Encoding::for_label(other.label().as_bytes())
                .ok_or_else(|| DocError::InvalidEncoding(format!("Unknown encoding: {}", other.label())))?;
            let (cow, _) = enc.decode_without_bom_handling(bytes);
            (false, cow.into_owned())
        }
    };
    let lossy = encode_raw(&text, forced, bom).map(|b| b != bytes).unwrap_or(true);
    let (eol, mixed_eol) = detect_eol(&text);
    Ok(Decoded { text: normalize_eol(&text), encoding: forced.clone(), bom, eol, mixed_eol, lossy })
}

/// Encode text for saving. Errors (rather than silently corrupting) when a character cannot be
/// represented in the target encoding.
pub fn encode(text: &str, encoding: &Enc, bom: bool, eol: Eol) -> Result<Vec<u8>, DocError> {
    encode_raw(&apply_eol(text, eol), encoding, bom)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eol_majority_and_mixed_flag() {
        assert_eq!(detect_eol("a\nb\n"), (Eol::Lf, false));
        assert_eq!(detect_eol("a\r\nb\r\n"), (Eol::Crlf, false));
        assert_eq!(detect_eol("a\rb\r"), (Eol::Cr, false));
        assert_eq!(detect_eol("a\r\nb\r\nc\n"), (Eol::Crlf, true));
        assert_eq!(detect_eol("no newline"), (Eol::Lf, false));
    }

    #[test]
    fn utf16_odd_length_is_invalid() {
        assert!(matches!(decode(&[0xFF, 0xFE, 0x41]), Err(DocError::InvalidEncoding(_))));
    }

    #[test]
    fn enc_serialises_as_string() {
        assert_eq!(serde_json::to_string(&Enc::Utf16Le).unwrap(), "\"utf-16le\"");
        assert_eq!(serde_json::from_str::<Enc>("\"windows-1252\"").unwrap(), Enc::Windows1252);
        assert_eq!(serde_json::from_str::<Enc>("\"Shift_JIS\"").unwrap(), Enc::Other("Shift_JIS".into()));
        assert_eq!(serde_json::to_string(&Eol::Crlf).unwrap(), "\"crlf\"");
    }

    #[test]
    fn unrepresentable_char_is_an_error_not_corruption() {
        assert!(matches!(encode("snow \u{2603}", &Enc::Windows1252, false, Eol::Lf), Err(DocError::InvalidEncoding(_))));
    }

    #[test]
    fn stray_cr_is_normalised_before_applying_eol() {
        assert_eq!(apply_eol("a\rb\n", Eol::Crlf), "a\r\nb\r\n");
    }

    #[test]
    fn invalid_byte_after_utf8_bom_is_lossy() {
        let d = decode(&[0xEF, 0xBB, 0xBF, b'a', 0xFF, b'b']).unwrap();
        assert!(d.lossy);
    }

    #[test]
    fn lone_utf16_surrogate_is_lossy() {
        let d = decode(&[0xFF, 0xFE, 0x00, 0xD8, 0x41, 0x00]).unwrap();
        assert!(d.lossy);
    }

    #[test]
    fn clean_and_mixed_eol_inputs_are_not_lossy() {
        assert!(!decode(b"a\r\nb\nc\r").unwrap().lossy);
        assert!(!decode(&[0xFF, 0xFE, 0x41, 0x00]).unwrap().lossy);
        assert!(!decode(b"").unwrap().lossy);
    }

    #[test]
    fn non_round_tripping_guess_falls_back_to_windows_1252() {
        // 0x81 0x20 is a malformed Shift_JIS sequence: decoding it loses the original bytes.
        let bytes = [b'a', 0x81, 0x20, 0x82, b'b'];
        let (enc, text) = resolve_guess(&bytes, encoding_rs::SHIFT_JIS);
        assert_eq!(enc, Enc::Windows1252);
        assert_eq!(encode_raw(&text, &enc, false).unwrap(), bytes);
        // A guess that does round-trip is kept.
        let sjis = [0x93, 0xfa];
        assert_eq!(resolve_guess(&sjis, encoding_rs::SHIFT_JIS).0, Enc::Other("Shift_JIS".into()));
    }

    #[test]
    fn forced_encoding_overrides_detection() {
        // "caf\xe9" is windows-1252; read as UTF-8 it is malformed, so it decodes lossily.
        let bytes = b"caf\xe9\r\n";
        let w = decode_as(bytes, &Enc::Windows1252).unwrap();
        assert_eq!((w.text.as_str(), w.encoding.clone(), w.bom, w.eol, w.lossy), ("caf\u{e9}\n", Enc::Windows1252, false, Eol::Crlf, false));
        let u = decode_as(bytes, &Enc::Utf8).unwrap();
        assert!(u.lossy && u.text.contains('\u{FFFD}'));
        // Shift_JIS bytes read as Windows-1252 are mojibake but round-trip exactly.
        let sjis = [0x93, 0xfa, b'\n'];
        let d = decode_as(&sjis, &Enc::Other("Shift_JIS".into())).unwrap();
        assert_eq!((d.text.as_str(), d.lossy), ("\u{65e5}\n", false));
    }

    #[test]
    fn forced_encoding_keeps_and_strips_its_own_bom() {
        let le = [0xFF, 0xFE, b'h', 0x00, b'i', 0x00];
        let d = decode_as(&le, &Enc::Utf16Le).unwrap();
        assert_eq!((d.text.as_str(), d.bom, d.lossy), ("hi", true, false));
        // The BOM of another encoding is just text to this one.
        let d = decode_as(&le, &Enc::Windows1252).unwrap();
        assert!(!d.bom && d.text.starts_with("\u{ff}\u{fe}"));
        let u8bom = [0xEF, 0xBB, 0xBF, b'a'];
        let d = decode_as(&u8bom, &Enc::Utf8).unwrap();
        assert_eq!((d.text.as_str(), d.bom, d.lossy), ("a", true, false));
        assert!(matches!(decode_as(&[0xFF, 0xFE, 0x41], &Enc::Utf16Le), Err(DocError::InvalidEncoding(_))));
        assert!(matches!(decode_as(b"x", &Enc::Other("no-such".into())), Err(DocError::InvalidEncoding(_))));
    }
}

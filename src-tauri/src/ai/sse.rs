//! A small Server-Sent Events reader: bytes in, complete events out. Chunks may split a line, an event or a
//! multi-byte character anywhere.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SseEvent {
    pub event: Option<String>,
    pub data: String,
}

/// The most a single line, and a single event, may hold before the reply is refused as malformed.
pub const MAX_EVENT_BYTES: usize = 1024 * 1024;

#[derive(Default)]
pub struct SseParser {
    buf: Vec<u8>,
    event: Option<String>,
    data: Vec<String>,
    data_bytes: usize,
    bom_checked: bool,
}

const BOM: &[u8] = b"\xEF\xBB\xBF";

impl SseParser {
    /// Feeds bytes; `Err` when a line or an event grows past `MAX_EVENT_BYTES`.
    pub fn feed(&mut self, bytes: &[u8]) -> Result<Vec<SseEvent>, ()> {
        self.buf.extend_from_slice(bytes);
        if !self.bom_checked {
            if self.buf.len() < BOM.len() && BOM.starts_with(&self.buf) {
                return Ok(Vec::new());
            }
            if self.buf.starts_with(BOM) {
                self.buf.drain(..BOM.len());
            }
            self.bom_checked = true;
        }
        let mut out = Vec::new();
        let mut start = 0;
        while let Some((end, next)) = line_end(&self.buf, start) {
            let line = String::from_utf8_lossy(&self.buf[start..end]).into_owned();
            start = next;
            if let Some(ev) = self.line(&line) {
                out.push(ev);
            }
            if self.data_bytes > MAX_EVENT_BYTES {
                return Err(());
            }
        }
        self.buf.drain(..start);
        if self.buf.len() > MAX_EVENT_BYTES {
            return Err(());
        }
        Ok(out)
    }

    /// The stream ended: an event without its closing blank line still counts.
    pub fn finish(&mut self) -> Option<SseEvent> {
        if !self.buf.is_empty() {
            let rest = String::from_utf8_lossy(&std::mem::take(&mut self.buf)).trim_end_matches('\r').to_string();
            if let Some(ev) = self.line(&rest) {
                return Some(ev);
            }
        }
        self.dispatch()
    }

    fn line(&mut self, line: &str) -> Option<SseEvent> {
        if line.is_empty() {
            return self.dispatch();
        }
        if line.starts_with(':') {
            return None;
        }
        let (field, value) = match line.split_once(':') {
            Some((f, v)) => (f, v.strip_prefix(' ').unwrap_or(v)),
            None => (line, ""),
        };
        match field {
            "event" => self.event = Some(value.to_string()),
            "data" => {
                self.data_bytes += value.len() + 1;
                self.data.push(value.to_string());
            }
            _ => {}
        }
        None
    }

    fn dispatch(&mut self) -> Option<SseEvent> {
        let event = self.event.take();
        if self.data.is_empty() {
            return None;
        }
        self.data_bytes = 0;
        Some(SseEvent { event, data: std::mem::take(&mut self.data).join("\n") })
    }
}

/// The end of the line that starts at `from`, and where the next one starts: `\n`, `\r\n` or a lone `\r`. A `\r`
/// at the very end of the buffer waits for the next bytes, which may begin with `\n`.
fn line_end(buf: &[u8], from: usize) -> Option<(usize, usize)> {
    let rel = buf[from..].iter().position(|&b| b == b'\n' || b == b'\r')?;
    let i = from + rel;
    if buf[i] == b'\n' {
        return Some((i, i + 1));
    }
    match buf.get(i + 1) {
        Some(b'\n') => Some((i, i + 2)),
        Some(_) => Some((i, i + 1)),
        None => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn events_survive_any_chunking() {
        let text = "event: a\ndata: one\n\r\n: comment\ndata: x\ndata: y\n\ndata: tail";
        let whole = {
            let mut p = SseParser::default();
            let mut v = p.feed(text.as_bytes()).unwrap();
            v.extend(p.finish());
            v
        };
        assert_eq!(whole.len(), 3);
        assert_eq!(whole[0], SseEvent { event: Some("a".into()), data: "one".into() });
        assert_eq!(whole[1].data, "x\ny");
        assert_eq!(whole[2].data, "tail");
        for size in 1..7 {
            let mut p = SseParser::default();
            let mut v = Vec::new();
            for c in text.as_bytes().chunks(size) {
                v.extend(p.feed(c).unwrap());
            }
            v.extend(p.finish());
            assert_eq!(v, whole, "chunk size {size}");
        }
    }

    #[test]
    fn a_split_multibyte_character_is_kept_whole() {
        let bytes = "data: h\u{e9}llo \u{1f600}\n\n".as_bytes();
        for cut in 1..bytes.len() {
            let mut p = SseParser::default();
            let mut v = p.feed(&bytes[..cut]).unwrap();
            v.extend(p.feed(&bytes[cut..]).unwrap());
            assert_eq!(v.len(), 1);
            assert_eq!(v[0].data, "h\u{e9}llo \u{1f600}", "cut {cut}");
        }
    }

    fn all(chunks: &[&[u8]]) -> Vec<SseEvent> {
        let mut p = SseParser::default();
        let mut v = Vec::new();
        for c in chunks {
            v.extend(p.feed(c).unwrap());
        }
        v.extend(p.finish());
        v
    }

    #[test]
    fn a_lone_carriage_return_ends_a_line_even_split_from_its_newline() {
        let want = vec![SseEvent { event: None, data: "a".into() }, SseEvent { event: None, data: "b".into() }];
        assert_eq!(all(&[b"data: a\r\rdata: b\r\r"]), want);
        assert_eq!(all(&[b"data: a\r", b"\n\r", b"\ndata: b\r\n\r\n"]), want);
    }

    #[test]
    fn a_leading_byte_order_mark_is_dropped_even_when_split() {
        assert_eq!(all(&[b"\xEF\xBB\xBFdata: a\n\n"])[0].data, "a");
        assert_eq!(all(&[b"\xEF", b"\xBB\xBFdata: a\n\n"])[0].data, "a");
    }

    #[test]
    fn a_line_or_an_event_past_the_cap_is_refused() {
        let mut p = SseParser::default();
        assert!(p.feed(&vec![b'x'; MAX_EVENT_BYTES + 1]).is_err());
        let mut p = SseParser::default();
        let line = format!("data: {}\n", "y".repeat(200_000));
        let mut failed = false;
        for _ in 0..8 {
            if p.feed(line.as_bytes()).is_err() {
                failed = true;
                break;
            }
        }
        assert!(failed, "many data lines of one event must hit the cap");
    }
}

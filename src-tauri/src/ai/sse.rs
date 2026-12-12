//! A small Server-Sent Events reader: bytes in, complete events out. Chunks may split a line, an event or a
//! multi-byte character anywhere.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SseEvent {
    pub event: Option<String>,
    pub data: String,
}

#[derive(Default)]
pub struct SseParser {
    buf: Vec<u8>,
    event: Option<String>,
    data: Vec<String>,
}

impl SseParser {
    pub fn feed(&mut self, bytes: &[u8]) -> Vec<SseEvent> {
        self.buf.extend_from_slice(bytes);
        let mut out = Vec::new();
        let mut start = 0;
        while let Some(rel) = self.buf[start..].iter().position(|&b| b == b'\n') {
            let end = start + rel;
            let mut line = &self.buf[start..end];
            if line.last() == Some(&b'\r') {
                line = &line[..line.len() - 1];
            }
            let line = String::from_utf8_lossy(line).into_owned();
            start = end + 1;
            if let Some(ev) = self.line(&line) {
                out.push(ev);
            }
        }
        self.buf.drain(..start);
        out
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
            "data" => self.data.push(value.to_string()),
            _ => {}
        }
        None
    }

    fn dispatch(&mut self) -> Option<SseEvent> {
        let event = self.event.take();
        if self.data.is_empty() {
            return None;
        }
        Some(SseEvent { event, data: std::mem::take(&mut self.data).join("\n") })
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
            let mut v = p.feed(text.as_bytes());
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
                v.extend(p.feed(c));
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
            let mut v = p.feed(&bytes[..cut]);
            v.extend(p.feed(&bytes[cut..]));
            assert_eq!(v.len(), 1);
            assert_eq!(v[0].data, "h\u{e9}llo \u{1f600}", "cut {cut}");
        }
    }
}

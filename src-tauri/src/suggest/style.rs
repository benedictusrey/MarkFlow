//! Style hints (Helpful mode, English only): a sentence of more than 35 words, filler words and passive voice.
//! All of them look at prose only (code, URLs, math and link addresses are masked out first) and offer no fix that
//! is safe: they are the author's words.
use super::scan::{lines, tokens, Token};
use super::{DiagKind, Hit, HitFix};

pub const LONG_SENTENCE: &str = "style.long-sentence";
pub const FILLER: &str = "style.filler";
pub const PASSIVE: &str = "style.passive";

/// A sentence is long past this many words (A7).
pub const LONG_WORDS: usize = 35;

const FILLERS: [&str; 10] = ["very", "really", "basically", "actually", "literally", "simply", "just", "quite", "extremely", "totally"];

const BE: [&str; 8] = ["am", "is", "are", "was", "were", "be", "been", "being"];

/// Participles that do not end in -ed.
const IRREGULAR: [&str; 40] = [
    "known", "made", "done", "given", "taken", "written", "seen", "shown", "built", "found", "held", "kept", "left", "lost", "paid", "sent", "sold", "told", "thought", "understood", "begun", "broken", "chosen",
    "driven", "eaten", "fallen", "forgotten", "gotten", "hidden", "spoken", "stolen", "worn", "won", "brought", "caught", "taught", "bought", "drawn", "grown", "thrown",
];

/// Words that end in -ed and describe how someone feels or what something is, rather than something done to it.
const ADJECTIVES: [&str; 17] = [
    "tired", "excited", "interested", "worried", "bored", "scared", "surprised", "pleased", "concerned", "confused", "married", "determined", "supposed", "ashamed", "indeed", "hundred", "needed",
];

fn is_participle(w: &str) -> bool {
    let l = w.to_lowercase();
    if ADJECTIVES.contains(&l.as_str()) {
        return false;
    }
    IRREGULAR.contains(&l.as_str()) || (l.len() >= 5 && l.ends_with("ed") && !l.ends_with("eed"))
}

/// Where a sentence ends, as byte offsets in `s`: after a full stop, `!` or `?` that is followed by a space and a
/// capital or digit (so `e.g. this` and `1.5` do not end one), and before a list item, a heading or a table row.
fn sentence_ends(s: &str) -> Vec<usize> {
    let mut ends = Vec::new();
    let b = s.as_bytes();
    for i in 0..b.len() {
        if matches!(b[i], b'.' | b'!' | b'?') && (i + 1 == b.len() || b[i + 1].is_ascii_whitespace()) {
            let next = s[i + 1..].trim_start().chars().next();
            if next.is_none_or(|c| !c.is_lowercase()) {
                ends.push(i + 1);
            }
        }
    }
    for (n, (start, _)) in lines(s).into_iter().enumerate() {
        let line = s[start..].lines().next().unwrap_or("").trim_start();
        let item = line.starts_with(['#', '>', '|']) || (line.len() > 1 && line.starts_with(['-', '*', '+']) && line[1..].starts_with(' ')) || line.split('.').next().is_some_and(|d| !d.is_empty() && d.len() < 10 && d.bytes().all(|c| c.is_ascii_digit()) && line[d.len()..].starts_with(". "));
        if n > 0 && item {
            ends.push(start);
        }
    }
    ends.sort_unstable();
    ends.dedup();
    ends
}

/// The hits for one block of prose. `masked` is the block text with everything that is not prose blanked out.
pub fn check(masked: &str, headingish: bool) -> Vec<Hit> {
    let mut out = Vec::new();
    if headingish {
        return out;
    }
    let toks: Vec<Token> = tokens(masked);
    // Long sentences.
    let ends = sentence_ends(masked);
    let mut boundary = 0;
    let mut count = 0usize;
    let mut last_end = 0usize;
    let mut sentence_first_tok: Option<usize> = None;
    let flush = |count: usize, from: Option<usize>, to: usize, out: &mut Vec<Hit>| {
        if count > LONG_WORDS {
            if let Some(f) = from {
                out.push(Hit { from: f, to, kind: DiagKind::Style, rule: LONG_SENTENCE, params: vec![("count", count.to_string())], fixes: Vec::new() });
            }
        }
    };
    for t in &toks {
        while boundary < ends.len() && ends[boundary] <= t.start {
            flush(count, sentence_first_tok, last_end, &mut out);
            count = 0;
            sentence_first_tok = None;
            boundary += 1;
        }
        if masked[t.start..t.end].chars().any(|c| c.is_alphanumeric()) {
            if sentence_first_tok.is_none() {
                sentence_first_tok = Some(t.start);
            }
            count += 1;
            last_end = t.end;
        }
    }
    flush(count, sentence_first_tok, last_end, &mut out);

    // Filler words and passive voice.
    for (i, t) in toks.iter().enumerate() {
        let w = &masked[t.start..t.end];
        let l = w.to_lowercase();
        if FILLERS.contains(&l.as_str()) {
            // The word and the space before it (or after it at the start of a line), so the sentence closes up.
            let (from, to) = if t.start > 0 && masked.as_bytes()[t.start - 1] == b' ' { (t.start - 1, t.end) } else if masked.as_bytes().get(t.end) == Some(&b' ') { (t.start, t.end + 1) } else { (t.start, t.end) };
            let fix = HitFix { key: "suggest.fix.removeWord", params: vec![("word", w.to_string())], safe: false, changes: vec![(from, to, String::new())] };
            out.push(Hit { from: t.start, to: t.end, kind: DiagKind::Style, rule: FILLER, params: vec![("word", w.to_string())], fixes: vec![fix] });
        }
        if BE.contains(&l.as_str()) {
            // `was` + a participle, with at most one adverb between.
            let gap_ok = |a: &Token, b: &Token| masked[a.end..b.start].chars().all(|c| c == ' ' || c == '\t');
            let mut j = i + 1;
            if let Some(n) = toks.get(j) {
                if gap_ok(t, n) && masked[n.start..n.end].to_lowercase().ends_with("ly") && masked[n.start..n.end].len() > 3 {
                    j += 1;
                }
            }
            if let Some(p) = toks.get(j) {
                if gap_ok(&toks[j - 1], p) && is_participle(&masked[p.start..p.end]) {
                    out.push(Hit { from: t.start, to: p.end, kind: DiagKind::Style, rule: PASSIVE, params: vec![("phrase", masked[t.start..p.end].to_string())], fixes: Vec::new() });
                }
            }
        }
    }
    out.sort_by_key(|h| h.from);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rules(text: &str) -> Vec<(&'static str, String)> {
        check(text, false).into_iter().map(|h| (h.rule, text[h.from..h.to].to_string())).collect()
    }

    #[test]
    fn a_sentence_over_35_words_is_long_and_35_is_not() {
        let w35 = format!("Word {}", vec!["word"; 34].join(" "));
        assert!(rules(&format!("{w35}.")).iter().all(|(r, _)| *r != LONG_SENTENCE));
        let w36 = format!("Word {}", vec!["word"; 35].join(" "));
        let found = rules(&format!("Short one. {w36}. Short again."));
        assert_eq!(found.iter().filter(|(r, _)| *r == LONG_SENTENCE).count(), 1);
        assert_eq!(found[0].1, w36);
    }

    #[test]
    fn full_stops_in_abbreviations_and_numbers_do_not_split_and_list_items_do() {
        let w = vec!["word"; 20].join(" ");
        // 20 + 20 words with `e.g. ` between: one sentence of 41 words.
        let one = format!("{w} e.g. {w}.");
        assert_eq!(rules(&one).iter().filter(|(r, _)| *r == LONG_SENTENCE).count(), 1);
        let items = format!("- {w}\n- {w}\n- {w}\n");
        assert!(rules(&items).iter().all(|(r, _)| *r != LONG_SENTENCE));
    }

    #[test]
    fn filler_words_have_a_fix_that_closes_the_gap() {
        let t = "It is really a good plan.";
        let hits = check(t, false);
        let h = hits.iter().find(|h| h.rule == FILLER).unwrap();
        assert_eq!(&t[h.from..h.to], "really");
        assert!(!h.fixes[0].safe);
        assert_eq!(h.fixes[0].changes, vec![(5, 12, String::new())]);
    }

    #[test]
    fn passive_voice_is_found_with_an_adverb_and_adjectives_are_not() {
        assert_eq!(rules("The file was deleted by mistake."), [("style.passive", "was deleted".into())]);
        assert_eq!(rules("The page was quickly written."), [("style.passive", "was quickly written".into())]);
        assert!(rules("I am tired and excited.").is_empty());
        assert!(rules("The record is kept in a safe place.").iter().any(|(r, _)| *r == PASSIVE));
    }

    #[test]
    fn headings_get_no_style_hints() {
        assert!(check("A very long heading was written", true).is_empty());
    }
}

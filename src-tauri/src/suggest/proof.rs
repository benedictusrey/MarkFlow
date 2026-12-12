//! Spelling in a block of prose: words the checker does not know, and a word written twice in a row.
use super::scan::{checkable, tokens, Token};
use super::spell::SpellService;
use super::{DiagKind, Hit, HitFix};
use std::collections::HashMap;

pub const MISSPELLED: &str = "spelling.misspelled";
pub const REPEATED: &str = "spelling.repeated-word";

/// Pairs of words that are written twice on purpose.
const ALLOWED_TWICE: [&str; 3] = ["had had", "that that", "is is"];

/// `masked` is the block text with everything that is not prose blanked out. `lang` is None when there is nothing to
/// look words up in (the repeated-word rule needs no dictionary).
pub fn check(masked: &str, lang: Option<(&SpellService, &str)>) -> Vec<Hit> {
    let toks = tokens(masked);
    let mut out = Vec::new();
    // Repeated words: the same word twice with only white space between.
    for pair in toks.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        let (wa, wb) = (&masked[a.start..a.end], &masked[b.start..b.end]);
        if !masked[a.end..b.start].chars().all(char::is_whitespace) || masked[a.end..b.start].is_empty() {
            continue;
        }
        let letters = wa.chars().filter(|c| c.is_alphabetic()).count();
        if letters < 2 || wa.chars().any(|c| c.is_numeric() || c == '_') || !wa.to_lowercase().eq(&wb.to_lowercase()) {
            continue;
        }
        if ALLOWED_TWICE.contains(&format!("{} {}", wa.to_lowercase(), wb.to_lowercase()).as_str()) {
            continue;
        }
        // Underline the second one; the fix takes it out together with the space before it.
        let fix = HitFix { key: "suggest.fix.removeRepeat", params: vec![("word", wb.to_string())], safe: false, changes: vec![(a.end, b.end, String::new())] };
        out.push(Hit { from: b.start, to: b.end, kind: DiagKind::Spelling, rule: REPEATED, params: vec![("word", wb.to_string())], fixes: vec![fix] });
    }
    let Some((svc, language)) = lang else { return out };
    let words: Vec<(Token, String)> = toks.iter().copied().filter(|t| checkable(masked, *t)).map(|t| (t, masked[t.start..t.end].replace('\u{2019}', "'"))).collect();
    let mut unique: Vec<String> = words.iter().map(|(_, w)| w.clone()).collect();
    unique.sort();
    unique.dedup();
    if unique.is_empty() {
        return out;
    }
    let answers: HashMap<&String, Option<Vec<String>>> = unique.iter().zip(svc.check(language, &unique)).collect();
    for (t, w) in &words {
        let Some(Some(suggestions)) = answers.get(w) else { continue };
        let fixes = suggestions
            .iter()
            .map(|s| HitFix { key: "suggest.fix.word", params: vec![("word", s.clone())], safe: false, changes: vec![(t.start, t.end, s.clone())] })
            .collect();
        out.push(Hit { from: t.start, to: t.end, kind: DiagKind::Spelling, rule: MISSPELLED, params: vec![("word", masked[t.start..t.end].to_string())], fixes });
    }
    out.sort_by_key(|h| h.from);
    out
}

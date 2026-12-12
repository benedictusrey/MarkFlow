//! Spelling in a block of prose: words the checker does not know, and a word written twice in a row.
use super::scan::{checkable, tokens, Token};
use super::spell::SpellService;
use super::{DiagKind, Hit, HitFix};
use std::collections::HashMap;

pub const MISSPELLED: &str = "spelling.misspelled";
pub const REPEATED: &str = "spelling.repeated-word";

/// Pairs of words that are written twice on purpose.
const ALLOWED_TWICE: [&str; 3] = ["had had", "that that", "is is"];

/// `masked` is `text` with everything that is not prose blanked out (same offsets). `lang` is None when there is nothing to
/// look words up in (the repeated-word rule needs no dictionary).
pub fn check(text: &str, masked: &str, lang: Option<(&SpellService, &str)>) -> Vec<Hit> {
    let toks = tokens(masked);
    let mut out = Vec::new();
    // Repeated words: the same word twice with only white space between.
    for pair in toks.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        let (wa, wb) = (&masked[a.start..a.end], &masked[b.start..b.end]);
        // Only blanks in the text itself count: what was masked (code, math, a tag) sits between the two words.
        if !text[a.end..b.start].chars().all(char::is_whitespace) || text[a.end..b.start].is_empty() {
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
    // Words joined by single hyphens are looked up whole; the parts are looked at only when the whole is unknown.
    let mut groups: Vec<Vec<Token>> = Vec::new();
    for t in toks.iter().copied() {
        match groups.last_mut() {
            Some(g) if masked[g.last().expect("a group has a token").end..t.start] == *"-" => g.push(t),
            _ => groups.push(vec![t]),
        }
    }
    let fix_word = |s: &str| s.replace('\u{2019}', "'");
    // A group is looked up whole when every part is a word to look up; a part with digits leaves the whole alone,
    // and the parts that can be checked still are.
    let whole_of = |g: &[Token]| (g.len() > 1 && g.iter().all(|t| checkable(masked, *t))).then(|| fix_word(&masked[g[0].start..g[g.len() - 1].end]));
    let mut unique: Vec<String> = Vec::new();
    for g in &groups {
        unique.extend(whole_of(g));
        unique.extend(g.iter().filter(|t| checkable(masked, **t)).map(|t| fix_word(&masked[t.start..t.end])));
    }
    unique.sort();
    unique.dedup();
    if unique.is_empty() {
        return out;
    }
    let answers: HashMap<&String, Option<Vec<String>>> = unique.iter().zip(svc.check(language, &unique)).collect();
    for g in &groups {
        if let Some(whole) = whole_of(g) {
            if !matches!(answers.get(&whole), Some(Some(_))) {
                continue;
            }
        }
        for t in g.iter().filter(|t| checkable(masked, **t)) {
            let Some(Some(suggestions)) = answers.get(&fix_word(&masked[t.start..t.end])) else { continue };
            let fixes = suggestions
                .iter()
                .map(|s| HitFix { key: "suggest.fix.word", params: vec![("word", s.clone())], safe: false, changes: vec![(t.start, t.end, s.clone())] })
                .collect();
            out.push(Hit { from: t.start, to: t.end, kind: DiagKind::Spelling, rule: MISSPELLED, params: vec![("word", masked[t.start..t.end].to_string())], fixes });
        }
    }
    out.sort_by_key(|h| h.from);
    out
}

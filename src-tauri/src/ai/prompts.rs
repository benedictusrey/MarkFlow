//! The instructions each writing action sends. Short and plain: the model returns only the result, as Markdown,
//! in the author's formatting and language.
use crate::ai::provider::Effort;
use serde::Deserialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    /// Text that may follow the caret, shown as grey ghost text.
    Ghost,
    Improve,
    Shorten,
    Expand,
    FixGrammar,
    ToneFormal,
    ToneFriendly,
    ToneConcise,
    ToneConfident,
    Continue,
    Summarise,
    Outline,
    Titles,
    Translate,
    Ask,
}

/// What the writing experience sends along with an action.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Payload {
    /// The selection or paragraph the action works on.
    pub text: String,
    /// Headings above it, outermost first.
    pub heading_path: Vec<String>,
    /// The text before it (for `continue` and ghost text).
    pub before: String,
    /// The target language (for `translate`), by its English name.
    pub language: String,
    /// The question (for `ask`).
    pub question: String,
}

const COMMON: &str = "Reply with only the resulting text, as Markdown. Keep the author's formatting (headings, lists, links, code, emphasis) and their language. Do not add a preamble, quotes around the text, or notes about what you did.";

impl Action {
    /// Quick actions (ghost text) ask for little effort and a small reply; the rest are quality actions.
    pub fn effort(self) -> Effort {
        if self == Action::Ghost { Effort::Low } else { Effort::Medium }
    }

    pub fn max_tokens(self) -> u32 {
        match self {
            Action::Ghost => 1024,
            Action::Titles => 2048,
            Action::Summarise | Action::Outline | Action::Ask => 4096,
            _ => 8192,
        }
    }

    fn instruction(self, p: &Payload) -> String {
        let t = match self {
            Action::Ghost => "Continue the text at the cursor with the next one or two sentences, in the same voice. Return only the continuation, not the text before it.".to_string(),
            Action::Improve => "Improve the text: clearer, smoother and more precise, with the same meaning and about the same length.".to_string(),
            Action::Shorten => "Shorten the text while keeping its meaning and key details.".to_string(),
            Action::Expand => "Expand the text with relevant detail and explanation, in the same voice.".to_string(),
            Action::FixGrammar => "Fix spelling, grammar and punctuation. Change nothing else.".to_string(),
            Action::ToneFormal => "Rewrite the text in a formal tone, keeping its meaning.".to_string(),
            Action::ToneFriendly => "Rewrite the text in a warm, friendly tone, keeping its meaning.".to_string(),
            Action::ToneConcise => "Rewrite the text in a concise, direct tone, keeping its meaning.".to_string(),
            Action::ToneConfident => "Rewrite the text in a confident tone, keeping its meaning.".to_string(),
            Action::Continue => "Continue writing from where the text before the cursor stops, in the same voice. Return only the new text.".to_string(),
            Action::Summarise => "Summarise the text in a short paragraph.".to_string(),
            Action::Outline => "Write an outline of the text as a nested Markdown list.".to_string(),
            Action::Titles => "Suggest five titles for the text, as a Markdown list, one per line.".to_string(),
            Action::Translate => {
                let lang = if p.language.trim().is_empty() { "English" } else { p.language.trim() };
                format!("Translate the text into {lang}. Keep names, code and links unchanged.")
            }
            Action::Ask => "Answer the question using the text as context. Be brief and direct.".to_string(),
        };
        // Ghost text and continue must not echo the lead-in or add an answer's framing.
        format!("{t} {COMMON}")
    }
}

pub fn system_prompt(action: Action, payload: &Payload) -> String {
    format!("You are the writing assistant inside a Markdown editor. {}", action.instruction(payload))
}

/// The user message: the pieces the action needs, each in its own labelled block.
pub fn user_message(action: Action, p: &Payload) -> String {
    let mut out = String::new();
    if !p.heading_path.is_empty() {
        out.push_str(&format!("Section: {}\n\n", p.heading_path.join(" > ")));
    }
    match action {
        Action::Continue | Action::Ghost => {
            out.push_str(&format!("<before>\n{}\n</before>", if p.before.is_empty() { &p.text } else { &p.before }));
        }
        Action::Ask => {
            out.push_str(&format!("<question>\n{}\n</question>\n\n<text>\n{}\n</text>", p.question.trim(), p.text));
        }
        _ => out.push_str(&format!("<text>\n{}\n</text>", p.text)),
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [Action; 15] = [
        Action::Ghost, Action::Improve, Action::Shorten, Action::Expand, Action::FixGrammar, Action::ToneFormal, Action::ToneFriendly,
        Action::ToneConcise, Action::ToneConfident, Action::Continue, Action::Summarise, Action::Outline, Action::Titles, Action::Translate, Action::Ask,
    ];

    #[test]
    fn every_action_asks_for_only_the_result_in_markdown_in_the_authors_language() {
        for a in ALL {
            let s = system_prompt(a, &Payload::default());
            assert!(s.contains("only the resulting text") && s.contains("Markdown") && s.contains("their language"), "{a:?}");
            assert!(s.len() < 600, "{a:?} prompt is not short");
        }
    }

    #[test]
    fn translate_names_the_language_and_ask_carries_the_question() {
        let p = Payload { language: "French".into(), text: "Hello".into(), question: "What is this?".into(), heading_path: vec!["A".into(), "B".into()], ..Default::default() };
        assert!(system_prompt(Action::Translate, &p).contains("into French"));
        let u = user_message(Action::Ask, &p);
        assert!(u.contains("What is this?") && u.contains("Hello") && u.starts_with("Section: A > B"));
        assert!(user_message(Action::Continue, &Payload { before: "Once".into(), ..Default::default() }).contains("<before>\nOnce"));
    }

    #[test]
    fn only_ghost_text_is_quick() {
        for a in ALL {
            assert_eq!(a.effort() == Effort::Low, a == Action::Ghost);
        }
        assert_eq!(Action::Ghost.max_tokens(), 1024);
        assert_eq!(Action::Improve.max_tokens(), 8192);
    }

    #[test]
    fn actions_deserialize_from_camel_case() {
        let a: Action = serde_json::from_str("\"fixGrammar\"").unwrap();
        assert_eq!(a, Action::FixGrammar);
        let a: Action = serde_json::from_str("\"toneFormal\"").unwrap();
        assert_eq!(a, Action::ToneFormal);
    }
}

//! The words Rust shows by itself (dialog filters, default file names, alert titles) come from the app's string
//! catalogue, `src/lib/i18n/en.json`: the same one the page's `t()` reads, so every user-facing string has one home.
use std::collections::HashMap;
use std::sync::OnceLock;

fn catalogue() -> &'static HashMap<String, String> {
    static MAP: OnceLock<HashMap<String, String>> = OnceLock::new();
    MAP.get_or_init(|| serde_json::from_str(include_str!("../../src/lib/i18n/en.json")).unwrap_or_default())
}

/// The string for `key`; the key itself when the catalogue lacks it (a test checks every key Rust uses exists).
pub fn t(key: &str) -> String {
    catalogue().get(key).cloned().unwrap_or_else(|| key.to_string())
}

/// Every key Rust reads, so a test can check the catalogue has them.
pub const KEYS: &[&str] = &[
    "doc.untitled",
    "dialog.filter.markdown",
    "dialog.filter.text",
    "dialog.filter.documents",
    "dialog.filter.word",
    "dialog.filter.all",
    "dialog.filter.theme",
    "dialog.filter.images",
    "dialog.filter.html",
    "dialog.filter.pdf",
    "dialog.filter.docx",
    "alert.note",
    "alert.tip",
    "alert.important",
    "alert.warning",
    "alert.caution",
];

/// The title an alert shows when the document gives it none (`> [!NOTE]`).
pub fn alert_title(kind: comrak::nodes::AlertType) -> String {
    use comrak::nodes::AlertType::*;
    t(match kind {
        Note => "alert.note",
        Tip => "alert.tip",
        Important => "alert.important",
        Warning => "alert.warning",
        Caution => "alert.caution",
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_key_rust_uses_is_in_the_catalogue() {
        let missing: Vec<_> = super::KEYS.iter().filter(|k| !super::catalogue().contains_key(**k)).collect();
        assert!(missing.is_empty(), "{missing:?}");
    }

    /// Every literal key passed to `i18n::t` in the Rust sources is listed in KEYS (and so checked above).
    #[test]
    fn keys_lists_every_literal_lookup() {
        fn walk(dir: &std::path::Path, out: &mut Vec<String>) {
            for e in std::fs::read_dir(dir).unwrap().flatten() {
                let p = e.path();
                if p.is_dir() {
                    walk(&p, out);
                } else if p.extension().is_some_and(|x| x == "rs") {
                    out.push(std::fs::read_to_string(p).unwrap());
                }
            }
        }
        let mut texts = Vec::new();
        walk(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut texts);
        let needle = ["i18n::t", "(\""].concat();
        for text in texts {
            for part in text.split(&needle).skip(1) {
                let key = part.split('"').next().unwrap();
                assert!(super::KEYS.contains(&key), "{key} is not in KEYS");
            }
        }
    }

    #[test]
    fn alert_titles_are_words() {
        assert_eq!(super::alert_title(comrak::nodes::AlertType::Warning), "Warning");
        assert_eq!(super::t("doc.untitled"), "Untitled");
    }
}

//! A Hunspell-format dictionary through `spellbook`, for Linux. Not compiled on Windows and not verified there.
//!
//! The en_US `.aff` and `.dic` files are read from the application's resources folder (`dictionaries/`, bundled
//! only in Linux builds) or, failing that, from the system's hunspell folders.
use super::{Language, SpellBackend, SUGGESTIONS};
use spellbook::Dictionary;
use std::path::PathBuf;
use std::sync::OnceLock;

pub struct Hunspell {
    dict: OnceLock<Result<Dictionary, String>>,
}

impl Hunspell {
    pub fn new() -> Self {
        Hunspell { dict: OnceLock::new() }
    }

    fn folders() -> Vec<PathBuf> {
        let mut v = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                v.push(dir.join("dictionaries"));
                v.push(dir.join("../lib/markflow/dictionaries"));
            }
        }
        v.push("/usr/share/hunspell".into());
        v.push("/usr/share/myspell".into());
        v
    }

    fn load() -> Result<Dictionary, String> {
        for dir in Self::folders() {
            let (aff, dic) = (dir.join("en_US.aff"), dir.join("en_US.dic"));
            if let (Ok(a), Ok(d)) = (std::fs::read_to_string(&aff), std::fs::read_to_string(&dic)) {
                return Dictionary::new(&a, &d).map_err(|e| e.to_string());
            }
        }
        Err("The en_US dictionary was not found.".into())
    }

    fn dict(&self) -> Result<&Dictionary, String> {
        self.dict.get_or_init(Self::load).as_ref().map_err(|e| e.clone())
    }
}

impl SpellBackend for Hunspell {
    fn name(&self) -> &'static str {
        "Hunspell"
    }
    fn languages(&self) -> Result<Vec<Language>, String> {
        self.dict()?;
        Ok(vec![Language { tag: "en-US".into(), name: "English (United States)".into() }])
    }
    fn user_locale(&self) -> Option<String> {
        std::env::var("LANG").ok().and_then(|l| l.split('.').next().map(|s| s.replace('_', "-")))
    }
    fn check(&self, _language: &str, words: &[String]) -> Result<Vec<Option<Vec<String>>>, String> {
        let d = self.dict()?;
        Ok(words
            .iter()
            .map(|w| {
                if d.check(w) {
                    None
                } else {
                    let mut s = Vec::new();
                    d.suggest(w, &mut s);
                    s.truncate(SUGGESTIONS);
                    Some(s)
                }
            })
            .collect())
    }
}

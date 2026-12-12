//! Spelling through the operating system's checker (A7): the Windows spell checking API, NSSpellChecker on macOS,
//! and a bundled en_US dictionary through `spellbook` on Linux. Each lives behind the `SpellBackend` trait; the
//! `SpellService` on top adds MarkFlow's own word list (never the OS user dictionary), a cache of answers and the
//! choice of language.
use crate::doc::io::atomic_write;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

#[cfg(target_os = "linux")]
pub mod hunspell;
#[cfg(target_os = "macos")]
pub mod macos;
#[cfg(windows)]
pub mod windows;

/// How many suggestions a misspelling carries.
pub const SUGGESTIONS: usize = 5;
/// Answers kept so a word is looked up once.
const WORDS_CAP: usize = 20_000;
/// The longest word MarkFlow's own list takes.
const WORD_MAX: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Language {
    /// A BCP 47 tag such as `en-US`.
    pub tag: String,
    /// The name to show, in the user's language when the system knows it.
    pub name: String,
}

/// What a platform checker offers. `check` answers per word: `None` when it is spelled right, else the suggestions
/// (at most `SUGGESTIONS`, best first, possibly none).
pub trait SpellBackend: Send + Sync {
    fn name(&self) -> &'static str;
    fn languages(&self) -> Result<Vec<Language>, String>;
    /// The language of the user's account on this system, as a tag.
    fn user_locale(&self) -> Option<String>;
    fn check(&self, language: &str, words: &[String]) -> Result<Vec<Option<Vec<String>>>, String>;
}

/// The checker of this platform.
pub fn platform_backend() -> Arc<dyn SpellBackend> {
    #[cfg(windows)]
    return Arc::new(windows::WindowsSpell::new());
    #[cfg(target_os = "macos")]
    return Arc::new(macos::MacSpell);
    #[cfg(target_os = "linux")]
    return Arc::new(hunspell::Hunspell::new());
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    return Arc::new(Unavailable);
}

/// A platform without a checker: nothing is ever flagged.
#[allow(dead_code)]
pub struct Unavailable;
impl SpellBackend for Unavailable {
    fn name(&self) -> &'static str {
        "none"
    }
    fn languages(&self) -> Result<Vec<Language>, String> {
        Err("There is no spell checker on this system.".into())
    }
    fn user_locale(&self) -> Option<String> {
        None
    }
    fn check(&self, _: &str, _: &[String]) -> Result<Vec<Option<Vec<String>>>, String> {
        Err("There is no spell checker on this system.".into())
    }
}

/// MarkFlow's own list of words: one per line, lower case, in a file in the app data folder. It is never the OS list.
pub struct UserDictionary {
    path: Option<PathBuf>,
    words: BTreeSet<String>,
}

impl UserDictionary {
    pub fn load(path: Option<PathBuf>) -> Self {
        let words = path
            .as_ref()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .map(|t| t.lines().map(|l| l.trim().to_lowercase()).filter(|l| !l.is_empty() && l.chars().count() <= WORD_MAX).collect())
            .unwrap_or_default();
        UserDictionary { path, words }
    }
    pub fn contains(&self, word: &str) -> bool {
        self.words.contains(&word.to_lowercase())
    }
    /// Add a word and write the list. `Ok(false)` when it was there already.
    pub fn add(&mut self, word: &str) -> Result<bool, String> {
        let w = word.trim().to_lowercase();
        if w.is_empty() || w.chars().count() > WORD_MAX || w.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return Err("That is not a word the dictionary can take.".into());
        }
        if !self.words.insert(w) {
            return Ok(false);
        }
        if let Some(p) = &self.path {
            if let Some(dir) = p.parent() {
                std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            }
            let text: String = self.words.iter().map(|w| format!("{w}\n")).collect();
            atomic_write(p, text.as_bytes()).map_err(|e| e.to_string())?;
        }
        Ok(true)
    }
}

pub struct SpellService {
    backend: Arc<dyn SpellBackend>,
    dict: Mutex<UserDictionary>,
    /// Bumped whenever an answer could change (a word was added); part of the cache key of the checks.
    generation: AtomicU64,
    answers: Mutex<HashMap<(String, String), Option<Vec<String>>>>,
    languages: Mutex<Option<Result<Vec<Language>, String>>>,
    warned: AtomicBool,
}

impl SpellService {
    pub fn new(backend: Arc<dyn SpellBackend>, dictionary: Option<PathBuf>) -> Self {
        SpellService {
            backend,
            dict: Mutex::new(UserDictionary::load(dictionary)),
            generation: AtomicU64::new(1),
            answers: Mutex::new(HashMap::new()),
            languages: Mutex::new(None),
            warned: AtomicBool::new(false),
        }
    }

    pub fn backend_name(&self) -> &'static str {
        self.backend.name()
    }

    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::Relaxed)
    }

    fn warn(&self, why: &str) {
        if !self.warned.swap(true, Ordering::Relaxed) {
            eprintln!("markflow: spelling is off, the {} spell checker is not available: {why}", self.backend.name());
        }
    }

    /// The languages the system can check (empty when it has no checker).
    pub fn languages(&self) -> Vec<Language> {
        let mut slot = self.languages.lock().expect("languages lock");
        if slot.is_none() {
            *slot = Some(self.backend.languages());
        }
        match slot.as_ref().expect("filled above") {
            Ok(l) => l.clone(),
            Err(why) => {
                self.warn(why);
                Vec::new()
            }
        }
    }

    pub fn available(&self) -> bool {
        !self.languages().is_empty()
    }

    fn supported(&self, tag: &str) -> Option<String> {
        self.languages().into_iter().find(|l| l.tag.eq_ignore_ascii_case(tag)).map(|l| l.tag)
    }

    /// The language to check in for the setting `spellingLanguage`: the tag when the system has it; otherwise (and for
    /// `auto`) the language of the user's account when supported, else en-US.
    pub fn resolve(&self, setting: &str) -> String {
        if !setting.is_empty() && !setting.eq_ignore_ascii_case("auto") {
            if let Some(t) = self.supported(setting) {
                return t;
            }
        }
        if let Some(t) = self.backend.user_locale().and_then(|l| self.supported(&l)) {
            return t;
        }
        self.supported("en-US").unwrap_or_else(|| "en-US".to_string())
    }

    /// Look the words up in `language`: for each, `None` when it is fine or in MarkFlow's list, else its suggestions.
    /// When the system has no checker every word is fine.
    pub fn check(&self, language: &str, words: &[String]) -> Vec<Option<Vec<String>>> {
        let mut out: Vec<Option<Vec<String>>> = vec![None; words.len()];
        let mut ask: Vec<usize> = Vec::new();
        {
            let dict = self.dict.lock().expect("dictionary lock");
            let answers = self.answers.lock().expect("answers lock");
            for (i, w) in words.iter().enumerate() {
                if dict.contains(w) {
                    continue;
                }
                match answers.get(&(language.to_string(), w.clone())) {
                    Some(a) => out[i] = a.clone(),
                    None => ask.push(i),
                }
            }
        }
        if ask.is_empty() || !self.available() {
            return out;
        }
        let asked: Vec<String> = ask.iter().map(|&i| words[i].clone()).collect();
        match self.backend.check(language, &asked) {
            Ok(results) => {
                let mut answers = self.answers.lock().expect("answers lock");
                if answers.len() > WORDS_CAP {
                    answers.clear();
                }
                for (k, r) in ask.iter().zip(results) {
                    answers.insert((language.to_string(), words[*k].clone()), r.clone());
                    out[*k] = r;
                }
            }
            Err(why) => self.warn(&why),
        }
        out
    }

    /// Add a word to MarkFlow's list. Every answer that was cached is dropped through the generation.
    pub fn add_word(&self, word: &str) -> Result<(), String> {
        let added = self.dict.lock().expect("dictionary lock").add(word)?;
        if added {
            self.generation.fetch_add(1, Ordering::Relaxed);
        }
        Ok(())
    }
}

#[cfg(test)]
pub mod fake {
    //! A scripted checker for the tests: knows a few words, counts what it was asked.
    use super::*;
    use std::sync::atomic::AtomicUsize;

    pub struct Fake {
        pub asked: AtomicUsize,
        /// The words it calls misspelled (lower case); every other word is fine.
        pub bad: Vec<&'static str>,
        pub locale: Option<&'static str>,
    }
    impl Fake {
        pub fn new() -> Arc<Fake> {
            Arc::new(Fake { asked: AtomicUsize::new(0), bad: vec!["teh", "flurbo", "abcdef", "flurboxx"], locale: Some("fr-FR") })
        }
    }
    impl SpellBackend for Fake {
        fn name(&self) -> &'static str {
            "fake"
        }
        fn languages(&self) -> Result<Vec<Language>, String> {
            Ok(vec![Language { tag: "en-US".into(), name: "English (United States)".into() }, Language { tag: "de-DE".into(), name: "German".into() }])
        }
        fn user_locale(&self) -> Option<String> {
            self.locale.map(String::from)
        }
        fn check(&self, _: &str, words: &[String]) -> Result<Vec<Option<Vec<String>>>, String> {
            self.asked.fetch_add(words.len(), Ordering::Relaxed);
            Ok(words
                .iter()
                .map(|w| match w.to_lowercase().as_str() {
                    "teh" => Some(vec!["the".to_string(), "tech".to_string()]),
                    l if self.bad.contains(&l) => Some(Vec::new()),
                    _ => None,
                })
                .collect())
        }
    }
    impl SpellBackend for Arc<Fake> {
        fn name(&self) -> &'static str {
            "fake"
        }
        fn languages(&self) -> Result<Vec<Language>, String> {
            (**self).languages()
        }
        fn user_locale(&self) -> Option<String> {
            (**self).user_locale()
        }
        fn check(&self, l: &str, w: &[String]) -> Result<Vec<Option<Vec<String>>>, String> {
            (**self).check(l, w)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::fake::Fake;
    use super::*;

    fn service(dir: Option<&std::path::Path>) -> (SpellService, Arc<Fake>) {
        let fake = Fake::new();
        (SpellService::new(Arc::new(fake.clone()), dir.map(|d| d.join("spelling").join("dictionary.txt"))), fake)
    }

    #[test]
    fn language_falls_back_when_the_locale_or_the_setting_is_not_supported() {
        let (s, _) = service(None);
        // The account language (fr-FR) is not supported: en-US.
        assert_eq!(s.resolve("auto"), "en-US");
        assert_eq!(s.resolve("de-de"), "de-DE");
        assert_eq!(s.resolve("xx-YY"), "en-US");
    }

    #[test]
    fn answers_are_cached_and_the_second_ask_goes_nowhere() {
        let (s, fake) = service(None);
        let words = vec!["teh".to_string(), "word".to_string()];
        let first = s.check("en-US", &words);
        assert_eq!(first, vec![Some(vec!["the".to_string(), "tech".to_string()]), None]);
        assert_eq!(fake.asked.load(Ordering::Relaxed), 2);
        assert_eq!(s.check("en-US", &words), first);
        assert_eq!(fake.asked.load(Ordering::Relaxed), 2);
    }

    #[test]
    fn adding_a_word_persists_suppresses_it_after_a_reload_and_bumps_the_generation() {
        let d = tempfile::tempdir().unwrap();
        let (s, _) = service(Some(d.path()));
        let g = s.generation();
        assert!(s.check("en-US", &["flurbo".to_string()])[0].is_some());
        s.add_word("Flurbo").unwrap();
        assert!(s.generation() > g);
        assert_eq!(s.check("en-US", &["flurbo".to_string()]), vec![None]);
        let file = d.path().join("spelling").join("dictionary.txt");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "flurbo\n");
        // A new process: the list is read from the file.
        let (again, _) = service(Some(d.path()));
        assert_eq!(again.check("en-US", &["Flurbo".to_string()]), vec![None]);
        // Adding it twice changes nothing; nothing but the list is left in the folder.
        let g = again.generation();
        again.add_word("flurbo").unwrap();
        assert_eq!(again.generation(), g);
        assert_eq!(std::fs::read_dir(d.path().join("spelling")).unwrap().count(), 1);
        assert!(again.add_word("two words").is_err());
        assert!(again.add_word("").is_err());
    }
}

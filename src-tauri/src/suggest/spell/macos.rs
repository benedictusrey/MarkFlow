//! NSSpellChecker on macOS. Not built yet (see `platform_backend` in mod.rs) and not verified: it is written to the
//! same trait as the Windows backend and needs a build on a Mac before it is relied on.
//!
//! Known limitation: AppKit documents `NSSpellChecker` as a main-thread object, while the suggestion checks run on
//! worker threads (`spawn_blocking`). The generated bindings of objc2-app-kit 0.3 do not demand a `MainThreadMarker`
//! for it, so this compiles, but the calls below are not guaranteed safe off the main thread. Before this backend is
//! enabled for users, route `languages` and `check` through the main thread (for example with `dispatch2` or the
//! Tauri `run_on_main_thread`) and verify it on a Mac. Until then it is unverified and may be wrong.
use super::{Language, SpellBackend, SUGGESTIONS};
use objc2_app_kit::NSSpellChecker;
use objc2_foundation::{NSLocale, NSRange, NSString};

pub struct MacSpell;

impl SpellBackend for MacSpell {
    fn name(&self) -> &'static str {
        "macOS"
    }

    fn languages(&self) -> Result<Vec<Language>, String> {
        // SAFETY: `sharedSpellChecker` and `availableLanguages` take no arguments and return retained objects.
        let langs = unsafe { NSSpellChecker::sharedSpellChecker().availableLanguages() };
        Ok(langs
            .iter()
            .map(|l| {
                let tag = l.to_string().replace('_', "-");
                Language { name: tag.clone(), tag }
            })
            .collect())
    }

    fn user_locale(&self) -> Option<String> {
        // SAFETY: a class method with no arguments.
        let id = unsafe { NSLocale::currentLocale().localeIdentifier() };
        Some(id.to_string().replace('_', "-"))
    }

    fn check(&self, language: &str, words: &[String]) -> Result<Vec<Option<Vec<String>>>, String> {
        // SAFETY: the shared checker is used with plain NSString arguments and a zero document tag.
        unsafe {
            let checker = NSSpellChecker::sharedSpellChecker();
            let lang = NSString::from_str(&language.replace('-', "_"));
            let mut out = Vec::with_capacity(words.len());
            for w in words {
                let s = NSString::from_str(w);
                let found = checker.checkSpellingOfString_startingAt_language_wrap_inSpellDocumentWithTag_wordCount(&s, 0, Some(&lang), false, 0, std::ptr::null_mut());
                if found.location == usize::MAX / 2 + 1 || found.length == 0 {
                    out.push(None);
                    continue;
                }
                let range = NSRange { location: 0, length: s.length() };
                let guesses = checker.guessesForWordRange_inString_language_inSpellDocumentWithTag(range, &s, Some(&lang), 0);
                out.push(Some(guesses.map(|g| g.iter().take(SUGGESTIONS).map(|x| x.to_string()).collect()).unwrap_or_default()));
            }
            Ok(out)
        }
    }
}

//! The Windows spell checking API (`ISpellCheckerFactory` and `ISpellChecker`). The COM objects live on one
//! dedicated MTA thread, started on first use; requests reach it over a channel, so callers on any thread never touch COM.
use super::{Language, SpellBackend, SUGGESTIONS};
use ::windows::core::{PCWSTR, PWSTR};
use ::windows::Win32::Globalization::{
    GetLocaleInfoEx, GetUserDefaultLocaleName, ISpellChecker, ISpellCheckerFactory, ISpellingError, SpellCheckerFactory, CORRECTIVE_ACTION_REPLACE, LOCALE_SLOCALIZEDDISPLAYNAME,
};
use ::windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, IEnumString, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use std::collections::HashMap;
use std::sync::mpsc::{channel, sync_channel, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

type Answer = Result<Vec<Option<Vec<String>>>, String>;

enum Request {
    Languages(Sender<Result<Vec<Language>, String>>),
    Check { language: String, words: Vec<String>, reply: Sender<Answer> },
}

pub struct WindowsSpell {
    worker: OnceLock<Result<Mutex<Sender<Request>>, String>>,
}

impl WindowsSpell {
    pub fn new() -> Self {
        WindowsSpell { worker: OnceLock::new() }
    }

    fn worker(&self) -> Result<&Mutex<Sender<Request>>, String> {
        self.worker.get_or_init(start).as_ref().map_err(|e| e.clone())
    }

    fn ask<T>(&self, make: impl FnOnce(Sender<T>) -> Request) -> Result<T, String> {
        let (tx, rx) = channel();
        self.worker()?.lock().map_err(|_| "The spell check thread stopped.".to_string())?.send(make(tx)).map_err(|_| "The spell check thread stopped.".to_string())?;
        rx.recv_timeout(Duration::from_secs(20)).map_err(|_| "The spell checker did not answer.".to_string())
    }
}

impl SpellBackend for WindowsSpell {
    fn name(&self) -> &'static str {
        "Windows"
    }
    fn languages(&self) -> Result<Vec<Language>, String> {
        self.ask(Request::Languages)?
    }
    fn user_locale(&self) -> Option<String> {
        let mut buf = [0u16; 85];
        // SAFETY: the buffer is valid for its length; the call writes at most that many UTF-16 units.
        let n = unsafe { GetUserDefaultLocaleName(&mut buf) };
        (n > 1).then(|| String::from_utf16_lossy(&buf[..(n as usize) - 1]))
    }
    fn check(&self, language: &str, words: &[String]) -> Answer {
        self.ask(|reply| Request::Check { language: language.to_string(), words: words.to_vec(), reply })?
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

/// Read a COM string the callee allocated, and free it.
unsafe fn take(p: PWSTR) -> String {
    if p.is_null() {
        return String::new();
    }
    let s = p.to_string().unwrap_or_default();
    CoTaskMemFree(Some(p.0 as *const _));
    s
}

unsafe fn strings(e: &IEnumString) -> Vec<String> {
    let mut out = Vec::new();
    loop {
        let mut item = [PWSTR::null()];
        let mut got = 0u32;
        let hr = e.Next(&mut item, Some(&mut got));
        if hr.0 != 0 || got == 0 {
            break;
        }
        out.push(take(item[0]));
    }
    out
}

unsafe fn display_name(tag: &str) -> String {
    let w = wide(tag);
    let mut buf = [0u16; 128];
    let n = GetLocaleInfoEx(PCWSTR(w.as_ptr()), LOCALE_SLOCALIZEDDISPLAYNAME, Some(&mut buf));
    if n > 1 {
        String::from_utf16_lossy(&buf[..(n as usize) - 1])
    } else {
        tag.to_string()
    }
}

unsafe fn check_word(checker: &ISpellChecker, word: &str) -> Result<Option<Vec<String>>, String> {
    let w = wide(word);
    let errors = checker.Check(PCWSTR(w.as_ptr())).map_err(|e| e.message())?;
    let mut err: Option<ISpellingError> = None;
    let hr = errors.Next(&mut err);
    let Some(err) = err.filter(|_| hr.0 == 0) else { return Ok(None) };
    let mut out: Vec<String> = Vec::new();
    if err.CorrectiveAction().map(|a| a == CORRECTIVE_ACTION_REPLACE).unwrap_or(false) {
        if let Ok(r) = err.Replacement() {
            let r = take(r);
            if !r.is_empty() {
                out.push(r);
            }
        }
    }
    if let Ok(list) = checker.Suggest(PCWSTR(w.as_ptr())) {
        for s in strings(&list) {
            if !out.contains(&s) {
                out.push(s);
            }
        }
    }
    out.truncate(SUGGESTIONS);
    Ok(Some(out))
}

fn start() -> Result<Mutex<Sender<Request>>, String> {
    let (tx, rx) = channel::<Request>();
    let (ready_tx, ready_rx) = sync_channel::<Result<(), String>>(1);
    std::thread::Builder::new()
        .name("markflow-spell".into())
        .spawn(move || {
            // SAFETY: COM is initialised once for this thread (MTA), and every COM object stays on it.
            unsafe {
                if let Err(e) = CoInitializeEx(None, COINIT_MULTITHREADED).ok() {
                    let _ = ready_tx.send(Err(e.message()));
                    return;
                }
                let factory: ISpellCheckerFactory = match CoCreateInstance(&SpellCheckerFactory, None, CLSCTX_INPROC_SERVER) {
                    Ok(f) => f,
                    Err(e) => {
                        let _ = ready_tx.send(Err(e.message()));
                        return;
                    }
                };
                let _ = ready_tx.send(Ok(()));
                let mut checkers: HashMap<String, ISpellChecker> = HashMap::new();
                while let Ok(req) = rx.recv() {
                    match req {
                        Request::Languages(reply) => {
                            let r = factory.SupportedLanguages().map(|e| strings(&e)).map_err(|e| e.message()).map(|tags| {
                                tags.into_iter().map(|tag| Language { name: display_name(&tag), tag }).collect()
                            });
                            let _ = reply.send(r);
                        }
                        Request::Check { language, words, reply } => {
                            let r = (|| -> Answer {
                                if !checkers.contains_key(&language) {
                                    let w = wide(&language);
                                    let c = factory.CreateSpellChecker(PCWSTR(w.as_ptr())).map_err(|e| e.message())?;
                                    checkers.insert(language.clone(), c);
                                }
                                let checker = &checkers[&language];
                                words.iter().map(|w| check_word(checker, w)).collect()
                            })();
                            let _ = reply.send(r);
                        }
                    }
                }
            }
        })
        .map_err(|e| e.to_string())?;
    ready_rx.recv_timeout(Duration::from_secs(20)).map_err(|_| "The spell checker did not start.".to_string())??;
    Ok(Mutex::new(tx))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_system_checker_flags_teh_and_suggests_the_word_the() {
        let spell = WindowsSpell::new();
        let langs = match spell.languages() {
            Ok(l) if !l.is_empty() => l,
            other => {
                eprintln!("SKIPPED: ISpellCheckerFactory is not available on this machine ({other:?})");
                return;
            }
        };
        let tag = langs.iter().find(|l| l.tag.eq_ignore_ascii_case("en-US")).map(|l| l.tag.clone());
        let Some(tag) = tag else {
            eprintln!("SKIPPED: the en-US dictionary is not installed on this machine");
            return;
        };
        let out = spell.check(&tag, &["teh".into(), "the".into(), "flurboxx".into()]).unwrap();
        assert!(out[0].as_ref().is_some_and(|s| s.iter().any(|x| x == "the")), "teh -> {:?}", out[0]);
        assert_eq!(out[1], None);
        assert!(out[2].is_some());
        assert!(out[0].as_ref().unwrap().len() <= SUGGESTIONS);
    }
}

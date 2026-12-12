//! The AI commands. A key goes in through `ai_profile_save` once and never comes back out: nothing here returns
//! one, and the results are plain data. Every command runs off the main thread.
use crate::ai::keystore::KeyStore;
use crate::ai::profiles::{self, Preset, Presence, Profile, ProfileView};
use crate::ai::prompts::{self, Action, Payload};
use crate::ai::provider::{self, AiChunk, AiRequest, ChunkSink, Clients, Endpoint, GuardedSink, Limits, ModelInfo, TestReport};
use crate::error::AiError;
use crate::settings::{AiSettings, SettingsState};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tauri::State;
use tokio_util::sync::CancellationToken;

/// What the cached AI settings were read from: the file's modification time and size, and the write counter.
type Stamp = (Option<std::time::SystemTime>, u64, u64);

pub struct AiState {
    pub keys: Arc<dyn KeyStore>,
    pub clients: Clients,
    pub limits: Limits,
    presence: Presence,
    cache: Mutex<Option<(Stamp, AiSettings)>>,
    inflight: Arc<Mutex<HashMap<String, CancellationToken>>>,
    counter: std::sync::atomic::AtomicU64,
}

impl AiState {
    pub fn new(keys: Arc<dyn KeyStore>) -> Self {
        AiState { keys, clients: Clients::default(), limits: Limits::default(), presence: Presence::default(), cache: Mutex::new(None), inflight: Default::default(), counter: Default::default() }
    }

    /// Registers a running request under a new id.
    pub fn track(&self, token: CancellationToken) -> String {
        let id = format!("r{}", self.counter.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1);
        if let Ok(mut m) = self.inflight.lock() {
            m.insert(id.clone(), token);
        }
        id
    }

    pub fn running(&self) -> usize {
        self.inflight.lock().map(|m| m.len()).unwrap_or(0)
    }

    /// Stops every request in flight (the page reloaded or the window went away).
    pub fn cancel_all(&self) {
        if let Ok(m) = self.inflight.lock() {
            m.values().for_each(CancellationToken::cancel);
        }
    }
}

/// Identifies one running request; `ai_cancel` takes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct RequestId(pub String);

fn locked<T>(s: &SettingsState, f: impl FnOnce(&std::path::Path) -> Result<T, AiError>) -> Result<T, AiError> {
    let _g = s.lock.lock().map_err(|_| AiError::Settings("settings lock poisoned".into()))?;
    f(&s.dir)
}

/// The parsed AI settings, re-read only when the file or the write counter has changed.
fn ai_settings(s: &SettingsState, ai: &AiState) -> Result<AiSettings, AiError> {
    let _g = s.lock.lock().map_err(|_| AiError::Settings("settings lock poisoned".into()))?;
    let meta = std::fs::metadata(s.dir.join("settings.json")).ok();
    let stamp: Stamp = (meta.as_ref().and_then(|m| m.modified().ok()), meta.map(|m| m.len()).unwrap_or(0), s.generation.load(std::sync::atomic::Ordering::SeqCst));
    let mut cache = ai.cache.lock().map_err(|_| AiError::Settings("cache poisoned".into()))?;
    if let Some((st, v)) = cache.as_ref() {
        if *st == stamp {
            return Ok(v.clone());
        }
    }
    let fresh = crate::settings::load(&s.dir)?.ai;
    *cache = Some((stamp, fresh.clone()));
    Ok(fresh)
}

/// Run a write under the settings lock, then make every cache forget what it knew.
fn write<T>(s: &SettingsState, ai: &AiState, f: impl FnOnce(&std::path::Path) -> Result<T, AiError>) -> Result<T, AiError> {
    let r = locked(s, f);
    s.generation.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    if let Ok(mut c) = ai.cache.lock() {
        *c = None;
    }
    r
}

/// The endpoint for a profile, with its key, and the client that should talk to it.
fn endpoint(settings: &SettingsState, ai: &AiState, profile_id: &str) -> Result<Endpoint, AiError> {
    let profile = profiles::get(&ai_settings(settings, ai)?, profile_id)?;
    let key = profiles::key_for(ai.keys.as_ref(), &profile)?;
    Endpoint::from_profile(&profile, key)
}

#[tauri::command(async)]
pub fn ai_presets() -> Vec<Preset> {
    profiles::presets()
}

#[tauri::command(async)]
pub fn ai_profiles_list(settings: State<'_, SettingsState>, ai: State<'_, AiState>) -> Result<Vec<ProfileView>, AiError> {
    Ok(profiles::list(&ai_settings(&settings, &ai)?, ai.keys.as_ref(), &ai.presence))
}

/// Saves a profile. `key`, when given, is stored in the keychain and is never returned.
#[tauri::command(async)]
pub fn ai_profile_save(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile: Profile, key: Option<String>) -> Result<ProfileView, AiError> {
    write(&settings, &ai, |d| profiles::save(d, ai.keys.as_ref(), &ai.presence, profile, key))
}

#[tauri::command(async)]
pub fn ai_key_clear(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile_id: String) -> Result<ProfileView, AiError> {
    let current = ai_settings(&settings, &ai)?;
    profiles::clear_key(ai.keys.as_ref(), &ai.presence, &current, &profile_id)
}

#[tauri::command(async)]
pub fn ai_profile_delete(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile_id: String) -> Result<(), AiError> {
    write(&settings, &ai, |d| profiles::delete(d, ai.keys.as_ref(), &ai.presence, &profile_id))
}

#[tauri::command(async)]
pub async fn ai_test(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile_id: String) -> Result<TestReport, AiError> {
    let ep = endpoint(&settings, &ai, &profile_id)?;
    provider::test(ai.clients.for_url(&ep.base_url), &ep, ai.limits, &CancellationToken::new()).await
}

#[tauri::command(async)]
pub async fn ai_models(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile_id: String) -> Result<Vec<ModelInfo>, AiError> {
    let ep = endpoint(&settings, &ai, &profile_id)?;
    provider::list_models(ai.clients.for_url(&ep.base_url), &ep, ai.limits, &CancellationToken::new()).await
}

/// Starts a request and returns its id at once; the reply arrives on `channel` as text chunks and then one
/// `done` or `error`. If the page goes away the request is cancelled.
/// May this request go out? The page checks all of this first; this is the second lock, for a page that is
/// stale or wrong. `never_send` is what the document's sidecar says, `None` for a document with no file.
pub fn check_run(acknowledged: &[String], base_url: &str, expected_origin: &str, never_send: Option<Result<bool, String>>) -> Result<(), AiError> {
    match never_send {
        Some(Ok(true)) | Some(Err(_)) => return Err(AiError::NeverSend),
        _ => {}
    }
    let actual = url::Url::parse(base_url.trim()).map(|u| u.origin().ascii_serialization()).unwrap_or_default();
    if actual.is_empty() || actual != expected_origin {
        return Err(AiError::OriginChanged);
    }
    if !acknowledged.iter().any(|o| o == &actual) {
        return Err(AiError::Unacknowledged);
    }
    Ok(())
}

#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn ai_run(
    settings: State<'_, SettingsState>,
    ai: State<'_, AiState>,
    ignores: State<'_, crate::suggest::ignores::IgnoreStore>,
    grants: State<'_, crate::grants::Grants>,
    profile_id: String,
    action: Action,
    payload: Payload,
    doc_path: Option<std::path::PathBuf>,
    expected_origin: String,
    channel: Channel<AiChunk>,
) -> Result<RequestId, AiError> {
    // The never-send flag is looked up by the canonical path: a path on a drive or share nothing granted lives on is
    // refused before it is canonicalised (no SMB/WebDAV connection for a made-up path, R138).
    if doc_path.as_ref().is_some_and(|p| !grants.plausible(p)) {
        return Err(AiError::Invalid(crate::grants::PathNotGranted.to_string()));
    }
    let never_send = doc_path.as_ref().map(|p| ignores.try_get(p).map(|d| d.never_send));
    let current = ai_settings(&settings, &ai)?;
    let profile = profiles::get(&current, &profile_id)?;
    check_run(&current.acknowledged, &profile.base_url, &expected_origin, never_send)?;
    // Built from the very profile that was checked, not from a second read of the settings.
    let key = profiles::key_for(ai.keys.as_ref(), &profile)?;
    let ep = Endpoint::from_profile(&profile, key)?;
    ep.require_model()?;
    let req = AiRequest { system: prompts::system_prompt(action, &payload), user: prompts::user_message(action, &payload), max_tokens: action.max_tokens(), effort: action.effort() };
    let token = CancellationToken::new();
    let id = ai.track(token.clone());
    let (client, limits, inflight, key) = (ai.clients.for_url(&ep.base_url).clone(), ai.limits, ai.inflight.clone(), id.clone());
    let sink = GuardedSink { inner: channel, token: token.clone() };
    tauri::async_runtime::spawn(async move {
        provider::run_to_sink(&client, &ep, limits, &req, &sink as &dyn ChunkSink, &token).await;
        if let Ok(mut m) = inflight.lock() {
            m.remove(&key);
        }
    });
    Ok(RequestId(id))
}

/// Stops a request; the stream ends within a moment and reports `Cancelled`.
#[tauri::command(async)]
pub fn ai_cancel(ai: State<'_, AiState>, request_id: String) {
    if let Ok(m) = ai.inflight.lock() {
        if let Some(t) = m.get(&request_id) {
            t.cancel();
        }
    }
}

#[cfg(test)]
mod run_guard_tests {
    use super::*;

    const O: &str = "https://api.example.com";
    fn acked() -> Vec<String> {
        vec![O.to_string()]
    }

    #[test]
    fn allows_an_acknowledged_matching_origin() {
        assert!(check_run(&acked(), "https://api.example.com/v1", O, None).is_ok());
        assert!(check_run(&acked(), "https://api.example.com/v1", O, Some(Ok(false))).is_ok());
    }

    #[test]
    fn refuses_a_flagged_document() {
        let e = check_run(&acked(), "https://api.example.com/v1", O, Some(Ok(true))).unwrap_err();
        assert_eq!(e.kind(), "NeverSend");
    }

    #[test]
    fn fails_closed_when_the_sidecar_cannot_be_read() {
        let e = check_run(&acked(), "https://api.example.com/v1", O, Some(Err("bad json".into()))).unwrap_err();
        assert_eq!(e.kind(), "NeverSend");
    }

    #[test]
    fn refuses_a_mismatched_origin() {
        let e = check_run(&acked(), "https://other.example.net/v1", O, None).unwrap_err();
        assert_eq!(e.kind(), "OriginChanged");
    }

    #[test]
    fn refuses_an_unacknowledged_origin() {
        let e = check_run(&[], "https://api.example.com/v1", O, None).unwrap_err();
        assert_eq!(e.kind(), "Unacknowledged");
        let e = check_run(&["https://x.test".to_string()], "https://api.example.com", O, None).unwrap_err();
        assert_eq!(e.kind(), "Unacknowledged");
    }

    #[test]
    fn an_unreadable_base_url_is_a_changed_origin() {
        assert_eq!(check_run(&acked(), "not a url", O, None).unwrap_err().kind(), "OriginChanged");
    }

    #[test]
    fn try_get_fails_on_a_damaged_sidecar_and_reads_a_flag() {
        let dir = std::env::temp_dir().join(format!("mf-ng-{}", std::process::id()));
        let store = crate::suggest::ignores::IgnoreStore::new(dir.clone());
        let doc = dir.join("doc.md");
        assert_eq!(store.try_get(&doc).unwrap().never_send, false);
        store.set(&doc, &crate::suggest::ignores::DocIgnores { rules: vec![], never_send: true }).unwrap();
        assert!(store.try_get(&doc).unwrap().never_send);
        std::fs::write(store.file_for(&doc), b"{not json").unwrap();
        assert!(store.try_get(&doc).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}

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
#[tauri::command(async)]
pub fn ai_run(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile_id: String, action: Action, payload: Payload, channel: Channel<AiChunk>) -> Result<RequestId, AiError> {
    let ep = endpoint(&settings, &ai, &profile_id)?;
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

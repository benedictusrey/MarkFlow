//! The AI commands. A key goes in through `ai_profile_save` once and never comes back out: nothing here returns
//! one, and the results are plain data.
use crate::ai::keystore::KeyStore;
use crate::ai::profiles::{self, Preset, Profile, ProfileView};
use crate::ai::prompts::{self, Action, Payload};
use crate::ai::provider::{self, AiChunk, AiRequest, Endpoint, Limits, ModelInfo, TestReport};
use crate::error::AiError;
use crate::settings::SettingsState;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tauri::State;
use tokio_util::sync::CancellationToken;

pub struct AiState {
    pub keys: Arc<dyn KeyStore>,
    pub client: reqwest::Client,
    pub limits: Limits,
    inflight: Arc<Mutex<HashMap<String, CancellationToken>>>,
    counter: std::sync::atomic::AtomicU64,
}

impl AiState {
    pub fn new(keys: Arc<dyn KeyStore>) -> Self {
        AiState { keys, client: provider::build_client(), limits: Limits::default(), inflight: Default::default(), counter: Default::default() }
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

fn endpoint(settings: &SettingsState, ai: &AiState, profile_id: &str) -> Result<Endpoint, AiError> {
    let profile = locked(settings, |d| profiles::get(d, profile_id))?;
    let key = profiles::key_for(ai.keys.as_ref(), &profile)?;
    Endpoint::from_profile(&profile, key)
}

#[tauri::command]
pub fn ai_presets() -> Vec<Preset> {
    profiles::presets()
}

#[tauri::command]
pub fn ai_profiles_list(settings: State<'_, SettingsState>, ai: State<'_, AiState>) -> Result<Vec<ProfileView>, AiError> {
    locked(&settings, |d| profiles::list(d, ai.keys.as_ref()))
}

/// Saves a profile. `key`, when given, is stored in the keychain and is never returned.
#[tauri::command]
pub fn ai_profile_save(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile: Profile, key: Option<String>) -> Result<ProfileView, AiError> {
    locked(&settings, |d| profiles::save(d, ai.keys.as_ref(), profile, key))
}

#[tauri::command]
pub fn ai_key_clear(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile_id: String) -> Result<ProfileView, AiError> {
    locked(&settings, |d| profiles::clear_key(d, ai.keys.as_ref(), &profile_id))
}

#[tauri::command]
pub fn ai_profile_delete(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile_id: String) -> Result<(), AiError> {
    locked(&settings, |d| profiles::delete(d, ai.keys.as_ref(), &profile_id))
}

#[tauri::command]
pub async fn ai_test(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile_id: String) -> Result<TestReport, AiError> {
    let ep = endpoint(&settings, &ai, &profile_id)?;
    provider::test(&ai.client, &ep, ai.limits, &CancellationToken::new()).await
}

#[tauri::command]
pub async fn ai_models(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile_id: String) -> Result<Vec<ModelInfo>, AiError> {
    let ep = endpoint(&settings, &ai, &profile_id)?;
    provider::list_models(&ai.client, &ep, ai.limits, &CancellationToken::new()).await
}

/// Starts a request and returns its id at once; the reply arrives on `channel` as text chunks and then one
/// `done` or `error`.
#[tauri::command]
pub fn ai_run(settings: State<'_, SettingsState>, ai: State<'_, AiState>, profile_id: String, action: Action, payload: Payload, channel: Channel<AiChunk>) -> Result<RequestId, AiError> {
    let ep = endpoint(&settings, &ai, &profile_id)?;
    ep.require_model()?;
    let req = AiRequest { system: prompts::system_prompt(action, &payload), user: prompts::user_message(action, &payload), max_tokens: action.max_tokens(), effort: action.effort() };
    let id = format!("r{}", ai.counter.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1);
    let token = CancellationToken::new();
    ai.inflight.lock().map_err(|_| AiError::Settings("request list poisoned".into()))?.insert(id.clone(), token.clone());
    let (client, limits, inflight, key) = (ai.client.clone(), ai.limits, ai.inflight.clone(), id.clone());
    tauri::async_runtime::spawn(async move {
        provider::run_to_sink(&client, &ep, limits, &req, &channel, &token).await;
        if let Ok(mut m) = inflight.lock() {
            m.remove(&key);
        }
    });
    Ok(RequestId(id))
}

/// Stops a request; the stream ends within a moment and reports `Cancelled`.
#[tauri::command]
pub fn ai_cancel(ai: State<'_, AiState>, request_id: String) {
    if let Ok(m) = ai.inflight.lock() {
        if let Some(t) = m.get(&request_id) {
            t.cancel();
        }
    }
}
